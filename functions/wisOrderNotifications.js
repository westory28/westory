const { createHash } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');

// Student notices for Wis shop orders (2026-12-10). The canonical order command
// and auction settlement only write `semester_wis_orders`; this trigger reads
// that status change, so the production command function is not redeployed.
const CONFIG_PATH = 'site_settings/notification_config';
const TARGET_URL = '/student/points?tab=orders';
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const EVENTS = {
  APPROVED: {
    type: 'wis_order_approved',
    title: '구매가 승인되었습니다',
    body: '{productName} 구매가 승인되었습니다. 교무실로 방재석 선생님께 받으러 오세요.',
    priority: 'high',
  },
  FULFILLED: {
    type: 'wis_order_fulfilled',
    title: '구매가 완료되었습니다',
    body: '{productName} 전달을 마쳐 구매가 완료되었습니다.',
    priority: 'normal',
  },
  // 교사가 반려하거나 취소한 주문: 사유(reviewReason)를 함께 알린다. 학생 본인 취소는 알리지 않는다.
  REJECTED: {
    type: 'wis_order_rejected',
    title: '구매 신청이 취소되었습니다',
    body: '{productName} 신청이 취소되어 위스를 돌려드렸습니다. {reason}',
    priority: 'high',
  },
};
const eventFor = order => {
  if (order?.status === 'CANCELLED')
    return order.reviewedBy && order.reviewedBy !== order.studentUid ? EVENTS.REJECTED : undefined;
  return EVENTS[order?.status];
};
const TYPES = Object.values(EVENTS).map(event => event.type);

const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 180
  && !/[\\/\s\x00-\x1f\x7f]/.test(value) && !['.', '..'].includes(value);
const text = (value, maximum, fallback = '') =>
  (String(value ?? '').replace(/\s+/g, ' ').trim() || fallback).slice(0, maximum);
const render = (template, fallback, values) => {
  const source = String(template || '').trim();
  if (!source || [...source.matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
    .some(match => !Object.prototype.hasOwnProperty.call(values, match[1]))) return fallback;
  return source.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => values[key]) || fallback;
};
const notificationIdFor = (type, orderId) =>
  `n_${createHash('sha1').update(`${type}:${orderId}`).digest('hex')}`;

const createWisOrderNotificationService = ({ db, now = Date.now }) => {
  // Only a change INTO approved/fulfilled/rejected notifies: later merges that keep the
  // status (cutover metadata, memo edits) and retries of the same event do not.
  const notifyTransition = async (orderId, before, after) => {
    const event = eventFor(after);
    const skipped = reason => ({ status: 'skipped', reason });
    if (!event) return skipped('status_not_notified');
    if (before?.status === after.status) return skipped('status_unchanged');
    const uid = after.studentUid;
    if (!validId(orderId) || !validId(uid) || !/^\d{4}-[12]$/.test(after.semesterId || ''))
      return skipped('invalid_order');
    const [year, semester] = after.semesterId.split('-');
    const inboxRef = db.doc(`years/${year}/semesters/${semester}/notification_inboxes/${uid}`);
    const dedupeKey = `${event.type}:${orderId}`;
    const itemRef = inboxRef.collection('items').doc(notificationIdFor(event.type, orderId));
    return db.runTransaction(async transaction => {
      const [configSnapshot, existing, inbox] = await transaction.getAll(
        db.doc(CONFIG_PATH), itemRef, inboxRef);
      const config = configSnapshot.data() || {};
      const policy = config.eventPolicies?.[event.type] || {};
      if (config.enabled === false || config.studentNotificationsEnabled === false || policy.enabled === false)
        return skipped('disabled');
      if (existing.exists) return skipped('duplicate');
      const quantity = Number.isSafeInteger(after.quantity) && after.quantity > 0 ? after.quantity : 1;
      const values = {
        productName: text(after.productName, 80, '상품'),
        quantity: String(quantity),
        studentName: text(after.studentName, 40, '학생'),
        // 교사가 사유를 적지 않으면 화면이 채워 보내는 기본 문구는 학생에게 보이지 않게 한다.
        reason: /^교사 주문 (반려|취소)$/.test(text(after.reviewReason, 200)) ? '' : text(after.reviewReason, 200),
      };
      const at = Timestamp.fromMillis(now());
      const targetUrl = /\{([a-zA-Z0-9_]+)\}/.test(String(policy.targetUrl || ''))
        ? render(policy.targetUrl, TARGET_URL, values) : text(policy.targetUrl, 240, TARGET_URL);
      transaction.create(itemRef, {
        type: event.type,
        title: text(render(policy.titleTemplate, event.title, values), 80, '알림'),
        body: text(render(policy.bodyTemplate, render(event.body, event.body, values), values), 500),
        targetUrl: text(targetUrl, 240, TARGET_URL),
        entityType: 'wis_order', entityId: orderId,
        actorUid: validId(after.reviewedBy) ? after.reviewedBy : '',
        recipientUid: uid,
        priority: policy.priority === 'high' || policy.priority === 'normal' ? policy.priority : event.priority,
        dedupeKey, readAt: null, createdAt: at,
        expiresAt: new Date(at.toMillis() + RETENTION_MS),
      });
      transaction.set(inboxRef, {
        uid, unreadCount: Math.max(0, Number(inbox.data()?.unreadCount) || 0) + 1, updatedAt: at,
      }, { merge: true });
      return { status: 'created', type: event.type, itemId: itemRef.id };
    });
  };
  const handleOrderWritten = async event => {
    const after = event.data?.after?.exists ? event.data.after.data() : undefined;
    if (!after) return { status: 'skipped', reason: 'deleted' };
    const before = event.data?.before?.exists ? event.data.before.data() : undefined;
    return notifyTransition(event.params?.orderId, before, after);
  };
  return { notifyTransition, handleOrderWritten };
};

const createWisOrderNotificationTriggers = ({ db, register = onDocumentWritten }) => {
  const service = createWisOrderNotificationService({ db });
  return { notifyWisOrderStatusChange: register({ document: 'semester_wis_orders/{orderId}',
    database: '(default)', region: 'us-central1', timeoutSeconds: 60, memory: '256MiB',
    maxInstances: 5, retry: true }, service.handleOrderWritten) };
};

module.exports = { EVENTS, TYPES, notificationIdFor,
  createWisOrderNotificationService, createWisOrderNotificationTriggers };
