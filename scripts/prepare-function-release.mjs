import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { accessToken, cloud, readCallablePolicy } from './wispi-bonus-claim-release-cloud.mjs';
import { root, inventory, normalize, resourceFields, resourceValue, sha, sourceUrl, zipInventory } from './prepare-wispi-market-release.mjs';

// Source/configuration reads and local release preparation only. This never
// deploys a function, reads a student document or changes an application record.
//
// The committed change to each named functions file is replayed, hunk by
// hunk, onto the copy of that file that is live in the named function. The
// live file may lag the repository elsewhere; those lines are left exactly as
// they are. Repeat --file for a change that spans several files.
//
//   node scripts/prepare-function-release.mjs <prepare|preflight|verify>
//     --name commandYutRoomFast --region us-central1 --file yut.js
//     [--file yutCore.mjs] --baseline 7d75f01c --out output/yut-speed-20261125
//
// Two options for a function whose live file is not the baseline:
//   --hunks 1,3,4      apply only these hunks (numbered as `git diff -U3` lists them)
//   --whole --live-sha <first 12 hex of the live file's SHA-256>
//                      release the committed file as it is, for one reviewed
//                      live version; the lines that differ are recorded.
// Both options need a single --file.
//   --file-baseline wisStockFx.mjs=2405bb80
//                      a named file whose live copy is an older reviewed commit
//                      than --baseline: its change is taken from that commit,
//                      so the commits in between ride along for that file.
//   --add jumakCore/jumakCore.js
//                      a file the live function does not have yet (a new
//                      module the change requires), added whole from HEAD.
const option = (key) => { const index = process.argv.indexOf(`--${key}`); return index > 0 ? String(process.argv[index + 1] || '') : ''; };
const name = option('name'), region = option('region'), baseline = option('baseline'), out = option('out');
const changedFiles = process.argv.flatMap((value, index) => value === '--file' ? [String(process.argv[index + 1] || '')] : []);
assert.match(name, /^[A-Za-z][A-Za-z0-9]{2,62}$/, '--name');
assert.ok(['asia-northeast3', 'us-central1'].includes(region), '--region');
const addedFiles = process.argv.flatMap((value, index) => value === '--add' ? [String(process.argv[index + 1] || '')] : []);
assert.ok(changedFiles.length >= 1 && new Set([...changedFiles, ...addedFiles]).size === changedFiles.length + addedFiles.length, '--file');
for (const changedFile of [...changedFiles, ...addedFiles]) {
  assert.match(changedFile, /^[A-Za-z0-9_.\/-]+\.(js|mjs|cjs|json)$/, '--file (relative to functions/)');
  assert.ok(!changedFile.includes('..'), '--file');
}
assert.match(baseline, /^[0-9a-f]{7,40}$/, '--baseline');
const fileBaselines = Object.fromEntries(process.argv.flatMap((value, index) => value === '--file-baseline'
  ? [String(process.argv[index + 1] || '').split('=')] : []));
for (const [file, commit] of Object.entries(fileBaselines)) {
  assert.ok(changedFiles.includes(file), `--file-baseline names a --file: ${file}`);
  assert.match(String(commit), /^[0-9a-f]{7,40}$/, '--file-baseline <file>=<commit>');
}
assert.match(out, /^output\/[A-Za-z0-9_-]+$/, '--out output/<folder>');
const whole = process.argv.includes('--whole'), liveSha = option('live-sha');
const chosen = option('hunks') ? option('hunks').split(',').map(Number) : null;
assert.ok(!whole || /^[0-9a-f]{12}$/.test(liveSha), '--whole needs --live-sha <12 hex>');
assert.ok(!(whole && chosen), 'Use either --whole or --hunks');
assert.ok(!chosen || chosen.every((value) => Number.isInteger(value) && value >= 1), '--hunks 1,2,...');
assert.ok(changedFiles.length === 1 || (!whole && !chosen), '--whole and --hunks take a single --file');
const audit = path.join(root, out, `${name}-${region}`);
const release = path.join(audit, 'release');
const manifestPath = path.join(release, 'manifest.json');

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const planFor = (changedFile) => {
const base = fileBaselines[changedFile] || baseline;
const before = normalize(git('show', `${base}:functions/${changedFile}`));
// Only a committed file is released: the working copy must equal HEAD.
assert.equal(git('status', '--porcelain', '--', `functions/${changedFile}`).trim(), '', 'Commit the file before preparing a release');
const repository = normalize(git('show', `HEAD:functions/${changedFile}`));
// Each hunk becomes an exact "old block → new block" replacement with up to
// three lines of context on each side. Where the live file differs from the
// baseline right next to a change, the context on that side is shortened
// until the old block occurs exactly once; at least one context or removed
// line always remains, so the position is never guessed.
const hunks = normalize(git('diff', '--no-color', '-U3', base, '--', `functions/${changedFile}`))
  .split(/^@@ .*$/m).slice(1).map((body) =>
    body.replace(/^\n/, '').replace(/\n$/, '').split('\n').filter((line) => line !== '\\ No newline at end of file'));
assert.ok(hunks.length > 0, `The repository holds no change to release: ${changedFile}`);
const block = (lines, sign) => lines.filter((line) => line[0] !== sign).map((line) => line.slice(1)).join('\n');
const candidates = (lines) => {
  const lead = lines.findIndex((line) => line[0] !== ' ');
  const trail = lines.length - 1 - lines.findLastIndex((line) => line[0] !== ' ');
  const list = [];
  for (let dropLead = 0; dropLead <= lead; dropLead++) for (let dropTrail = 0; dropTrail <= trail; dropTrail++)
    list.push({ dropped: dropLead + dropTrail, lines: lines.slice(dropLead, lines.length - dropTrail) });
  return list.filter((item) => item.lines.some((line) => line[0] !== '+')).sort((a, b) => a.dropped - b.dropped);
};
assert.ok(!chosen || chosen.every((value) => value <= hunks.length), 'No such hunk');
const replay = (text, label, shortened = [], only = null) => hunks.reduce((current, lines, index) => {
  if (only && !only.includes(index + 1)) return current;
  const match = candidates(lines).find((item) => current.split(block(item.lines, '+')).length === 2);
  assert.ok(match, `${label}: hunk ${index + 1} must match exactly once`);
  if (match.dropped) shortened.push({ hunk: index + 1, droppedContextLines: match.dropped });
  return current.replace(block(match.lines, '+'), () => block(match.lines, '-'));
}, text);
const baselineShortened = [];
assert.equal(replay(before, 'baseline', baselineShortened), repository, `Replaying the hunks on the baseline must give the repository file: ${changedFile}`);
assert.deepEqual(baselineShortened, [], 'Every hunk matches the baseline with its full context');
return { changedFile, before, repository, hunks, replay };
};
const plans = changedFiles.map(planFor);
// Lines present on one side only, as a multiset.
const delta = (left, right) => {
  const counts = new Map();
  for (const line of left.split('\n')) counts.set(line, (counts.get(line) || 0) + 1);
  for (const line of right.split('\n')) counts.set(line, (counts.get(line) || 0) - 1);
  return [...counts].filter(([, count]) => count !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
};
const configuration = (value) => ({
  runtime: value.buildConfig.runtime,
  resources: Object.fromEntries(resourceFields.map((field) => [field, resourceValue(value.serviceConfig, field)])),
  allTrafficOnLatestRevision: value.serviceConfig.allTrafficOnLatestRevision,
  environmentHash: sha(JSON.stringify(value.serviceConfig.environmentVariables || {})),
  secretHash: sha(JSON.stringify(value.serviceConfig.secretEnvironmentVariables || [])),
  eventTrigger: sortedTrigger(value.eventTrigger),
});
// The API lists event filters in no fixed order; compare them as a set.
function sortedTrigger(trigger) {
  if (!trigger) return null;
  if (!trigger.eventFilters) return trigger;
  return { ...trigger, eventFilters: [...trigger.eventFilters]
    .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) };
}

const mode = process.argv[2];
assert.ok(['prepare', 'preflight', 'verify'].includes(mode), 'Choose prepare, preflight, or verify');
const token = await accessToken();
const metadata = (await cloud(`https://cloudfunctions.googleapis.com/v2/projects/history-quiz-yongsin/locations/${region}/functions/${name}`, token)).json();
assert.equal(metadata.state, 'ACTIVE');
assert.equal(metadata.buildConfig.runtime, 'nodejs22');
const source = metadata.buildConfig.source.storageSource;
const iam = await readCallablePolicy(token, metadata);
if (mode === 'prepare') {
  const bytes = (await cloud(sourceUrl(source), token)).body;
  const entries = await zipInventory(bytes);
  const results = plans.map(({ changedFile, before, repository, replay }) => {
    const original = entries.find((entry) => entry.path === changedFile)?.body.toString('utf8');
    assert.ok(original, `The deployed source does not contain ${changedFile}`);
    const shortened = [];
    const existingDifference = delta(normalize(original), before);
    if (whole) assert.ok(sha(normalize(original)).startsWith(liveSha), 'The live file is not the reviewed version');
    const patched = whole ? repository : replay(normalize(original), `${name}/${changedFile}`, shortened, chosen);
    // What the result would be, were the live file the baseline.
    const intended = chosen ? replay(before, 'baseline', [], chosen) : repository;
    if (!whole) assert.deepEqual(delta(patched, intended), existingDifference, `The edit must leave every other deployed line as it was: ${changedFile}`);
    const liveChange = delta(patched, normalize(original));
    const linesOf = (sign) => liveChange.filter(([, count]) => Math.sign(count) === sign)
      .map(([line, count]) => `${Math.abs(count)}x ${line.trim().slice(0, 110)}`);
    return { changedFile, patched, shortened, existingDifference, addedToLive: linesOf(1), removedFromLive: linesOf(-1) };
  });
  const patchedFiles = new Map(results.map((result) => [result.changedFile, result.patched]));
  const added = addedFiles.map((addedFile) => {
    assert.ok(!entries.some((entry) => entry.path === addedFile), `The deployed source already contains ${addedFile}`);
    assert.equal(git('status', '--porcelain', '--', `functions/${addedFile}`).trim(), '', 'Commit the file before preparing a release');
    return [addedFile, normalize(git('show', `HEAD:functions/${addedFile}`))];
  });
  const one = results.length === 1 ? results[0] : null;
  await fs.mkdir(path.dirname(release), { recursive: true });
  await fs.mkdir(release); // Refuse to overwrite an older or partial preparation.
  await fs.writeFile(path.join(release, 'original.zip'), bytes);
  for (const entry of entries) {
    const destination = path.join(release, 'functions', entry.path);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, patchedFiles.has(entry.path) ? patchedFiles.get(entry.path) : entry.body);
  }
  for (const [addedFile, body] of added) {
    const destination = path.join(release, 'functions', addedFile);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, body);
  }
  const expected = await inventory(path.join(release, 'functions'));
  const differences = expected.filter((entry) => entry.sha256 !== entries.find((item) => item.path === entry.path)?.sha256);
  assert.deepEqual(differences.map((entry) => entry.path).sort(), [...changedFiles, ...addedFiles].sort(), 'Only the named files may change');
  assert.equal(expected.length, entries.length + addedFiles.length);
  for (const changedFile of [...changedFiles, ...addedFiles]) {
    const file = path.join(release, 'functions', changedFile);
    if (changedFile.endsWith('.json')) JSON.parse(await fs.readFile(file, 'utf8'));
    else execFileSync(process.execPath, ['--check', file]);
  }
  await fs.writeFile(path.join(release, 'firebase.json'), JSON.stringify({ functions: {
    source: 'functions', codebase: 'default', runtime: metadata.buildConfig.runtime,
    ignore: ['node_modules', '.git', 'firebase-debug.log', 'firebase-debug.*.log'],
  } }, null, 2) + '\n');
  await fs.writeFile(manifestPath, JSON.stringify({ name, region, baseline, fileBaselines, source, updateTime: metadata.updateTime,
    originalRevision: metadata.serviceConfig.revision, archiveSha: sha(bytes), configuration: configuration(metadata),
    iam, expected, changedFiles, addedFiles, appliedHunks: whole ? 'whole file' : chosen || 'all',
    ...(one ? { hunks: plans[0].hunks.length, shortened: one.shortened, deployedLinesDifferingFromBaseline: one.existingDifference.length,
      addedToLive: one.addedToLive, removedFromLive: one.removedFromLive } : {}),
    files: results.map((result, index) => ({ file: result.changedFile, hunks: plans[index].hunks.length, shortened: result.shortened,
      deployedLinesDifferingFromBaseline: result.existingDifference.length, addedToLive: result.addedToLive, removedFromLive: result.removedFromLive })),
  }, null, 2) + '\n');
  console.log(JSON.stringify({ name, mode, release, files: expected.length, changedFiles, addedFiles, appliedHunks: whole ? 'whole file' : chosen || 'all',
    perFile: results.map((result, index) => ({ file: result.changedFile, hunks: plans[index].hunks.length, shortened: result.shortened,
      deployedLinesDifferingFromBaseline: result.existingDifference.length,
      addedToLive: result.addedToLive.length, removedFromLive: result.removedFromLive.length })),
    productionDataReads: 0, productionWrites: 0 }));
} else {
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  assert.deepEqual(configuration(metadata), { ...manifest.configuration,
    eventTrigger: sortedTrigger(manifest.configuration.eventTrigger) }, 'Runtime configuration changed');
  assert.deepEqual(iam, manifest.iam, 'Invocation permissions changed');
  assert.deepEqual(await inventory(path.join(release, 'functions')), manifest.expected, 'Prepared source changed');
  if (mode === 'preflight') {
    assert.deepEqual(source, manifest.source, 'Function was concurrently deployed');
    assert.equal(metadata.updateTime, manifest.updateTime);
  } else {
    const live = await zipInventory((await cloud(sourceUrl(source), token)).body);
    assert.deepEqual(live.map(({ body, ...entry }) => entry), manifest.expected, 'Deployed source mismatch');
  }
  console.log(JSON.stringify({ name, mode, matches: true, revision: metadata.serviceConfig.revision, generation: source.generation,
    productionDataReads: 0, productionWrites: 0 }));
}
