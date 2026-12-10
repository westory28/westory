const assert = require('node:assert/strict');
const test = require('node:test');
const { Timestamp } = require('firebase-admin/firestore');
const { createWisOrderNotificationService, notificationIdFor } = require('../wisOrderNotifications');

// Minimal in-memory Firestore: doc refs, getAll/create/set(merge) transactions.
const createDb = (seed = {}) => {
  const store = new Map(Object.entries(seed));
  const ref = path => ({
    path, id: path.split('/').pop(),
    collection: name => ({ doc: id => ref(`${path}/${name}/${id}`) }),
  });
  const snap = path => ({ exists: store.has(path), data: () => store.get(path) });
  const db = {
    store,
    doc: ref,
    runTransaction: async run => {
      const writes = [];
      const result = await run({
        getAll: async (...refs) => refs.map(item => snap(item.path)),
        create: (item, data) => {
          if (store.has(item.path)) throw new Error(`exists: ${item.path}`);
          writes.push(() => store.set(item.path, data));
        },
        set: (item, data, options) => writes.push(() => store.set(item.path,
          options?.merge ? { ...(store.get(item.path) || {}), ...data } : data)),
      });
      writes.forEach(write => write());
      return result;
    },
  };
  return db;
};
const order = (status, extra = {}) => ({ status, studentUid: 'student-1', semesterId: '2026-2',
  productName: '[예약] 금관 머리띠', quantity: 1, studentName: '김학생', reviewedBy: 'teacher-1', ...extra });
const inbox = 'years/2026/semesters/2/notification_inboxes/student-1';
const itemPath = (type, orderId = 'order-1') => `${inbox}/items/${notificationIdFor(type, orderId)}`;
const service = db => createWisOrderNotificationService({ db, now: () => 1796880000000 });

test('approval sends the pickup notice once and counts it unread', async () => {
  const db = createDb({ [inbox]: { uid: 'student-1', unreadCount: 2 } });
  const first = await service(db).notifyTransition('order-1', order('REQUESTED'), order('APPROVED'));
  assert.equal(first.status, 'created');
  const item = db.store.get(itemPath('wis_order_approved'));
  assert.equal(item.type, 'wis_order_approved');
  assert.equal(item.title, '구매가 승인되었습니다');
  assert.equal(item.body, '[예약] 금관 머리띠 구매가 승인되었습니다. 교무실로 방재석 선생님께 받으러 오세요.');
  assert.equal(item.targetUrl, '/student/points?tab=orders');
  assert.equal(item.recipientUid, 'student-1');
  assert.equal(item.entityId, 'order-1');
  assert.equal(item.priority, 'high');
  assert.equal(item.readAt, null);
  assert.ok(item.createdAt instanceof Timestamp);
  assert.equal(db.store.get(inbox).unreadCount, 3);
  const retry = await service(db).notifyTransition('order-1', order('REQUESTED'), order('APPROVED'));
  assert.deepEqual(retry, { status: 'skipped', reason: 'duplicate' });
  assert.equal(db.store.get(inbox).unreadCount, 3);
});

test('delivery (from approved or ready) sends the completion notice', async () => {
  const db = createDb();
  assert.equal((await service(db).notifyTransition('order-1', order('READY'), order('FULFILLED'))).status, 'created');
  const item = db.store.get(itemPath('wis_order_fulfilled'));
  assert.equal(item.title, '구매가 완료되었습니다');
  assert.equal(item.body, '[예약] 금관 머리띠 전달을 마쳐 구매가 완료되었습니다.');
  assert.equal(item.priority, 'normal');
  assert.equal(db.store.get(inbox).unreadCount, 1);
});

test('auction orders created as approved also get the pickup notice', async () => {
  const db = createDb();
  const result = await service(db).handleOrderWritten({ params: { orderId: 'bid-9' }, data: {
    before: { exists: false }, after: { exists: true, data: () => order('APPROVED', { source: 'auction' }) } } });
  assert.equal(result.status, 'created');
  assert.ok(db.store.has(itemPath('wis_order_approved', 'bid-9')));
});

test('other statuses, unchanged status and deletes send nothing', async () => {
  const db = createDb();
  for (const [before, after] of [[undefined, order('REQUESTED')], [order('APPROVED'), order('READY')],
    [order('REQUESTED'), order('REJECTED')], [order('APPROVED'), order('CANCELLED')],
    [order('APPROVED'), order('APPROVED', { memo: '바뀐 메모' })], [order('FULFILLED'), order('FULFILLED')]]) {
    assert.equal((await service(db).notifyTransition('order-1', before, after)).status, 'skipped');
  }
  const deleted = await service(db).handleOrderWritten({ params: { orderId: 'order-1' }, data: {
    before: { exists: true, data: () => order('APPROVED') }, after: { exists: false } } });
  assert.equal(deleted.reason, 'deleted');
  assert.equal(db.store.size, 0);
});

test('global, student and per-event switches turn the notice off', async () => {
  for (const config of [{ enabled: false }, { studentNotificationsEnabled: false },
    { eventPolicies: { wis_order_approved: { enabled: false } } }]) {
    const db = createDb({ 'site_settings/notification_config': config });
    const result = await service(db).notifyTransition('order-1', order('REQUESTED'), order('APPROVED'));
    assert.deepEqual(result, { status: 'skipped', reason: 'disabled' });
    assert.equal(db.store.has(itemPath('wis_order_approved')), false);
  }
});

test('teacher templates from notification settings are used, bad tokens fall back', async () => {
  const db = createDb({ 'site_settings/notification_config': { eventPolicies: {
    wis_order_approved: { titleTemplate: '{studentName} 수령 안내', bodyTemplate: '{productName} {quantity}개를 받으러 오세요.', priority: 'normal' },
    wis_order_fulfilled: { titleTemplate: '{unknown} 완료', bodyTemplate: '' },
  } } });
  await service(db).notifyTransition('order-1', order('REQUESTED'), order('APPROVED', { quantity: 2 }));
  const approved = db.store.get(itemPath('wis_order_approved'));
  assert.equal(approved.title, '김학생 수령 안내');
  assert.equal(approved.body, '[예약] 금관 머리띠 2개를 받으러 오세요.');
  assert.equal(approved.priority, 'normal');
  await service(db).notifyTransition('order-1', order('APPROVED'), order('FULFILLED'));
  const fulfilled = db.store.get(itemPath('wis_order_fulfilled'));
  assert.equal(fulfilled.title, '구매가 완료되었습니다');
  assert.equal(fulfilled.body, '[예약] 금관 머리띠 전달을 마쳐 구매가 완료되었습니다.');
});

test('malformed orders are ignored', async () => {
  const db = createDb();
  for (const after of [order('APPROVED', { studentUid: '' }), order('APPROVED', { studentUid: 'a/b' }),
    order('APPROVED', { semesterId: '2026' })]) {
    assert.equal((await service(db).notifyTransition('order-1', undefined, after)).reason, 'invalid_order');
  }
  assert.equal((await service(db).notifyTransition('', undefined, order('APPROVED'))).reason, 'invalid_order');
});
