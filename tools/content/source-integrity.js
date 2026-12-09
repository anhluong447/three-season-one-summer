'use strict';

const { execFileSync } = require('child_process');
const project = require('../lib/project');

const REVISION = 'b449855c191d1ac860d5cccf984cb38e6ec15dba';
const MANIFEST_HASH = '51860374140451dcc753ef562757d8af0b420be1aa136fe53b945423c6c5c510';

// Owner-approved R00 reference repairs, not a new baseline. Hashes cover whole files.
const APPROVED = new Map([
  ['data/dialogue/rival_mira.json', {
    before: 'ef1aa55104ee49661679377d331163c926f3854dc02c8b89aab564c861ea65be',
    after: '629e3cde7657e5d30799a2244a1d492d9d34be342026190c6c6581b0fe12237d',
  }],
  ['data/dialogue/rumors.json', {
    before: 'e49408639d19969be9fc674506a019d7eef0259e3c7a016d2b12cab0e2e95a0f',
    after: '94639a637472ce2888865866e7ede2f23c4e42cc4f31518b5a74e28efb539c0d',
  }],
  ['data/endings/consequences.json', {
    before: '5fd28a45ec73cf82d747193baa69083737989deac3fe0d746dfcec025523ae20',
    after: 'c4e0729ee7592dc43a50f31a5b151d6965c11987ab5af3c8504c739770bd328f',
  }],
  ['data/villagers.json', {
    before: '12da005834c0dcdafee0bea011f5172d00e05c060a1fc235f589414aa03aabcd',
    after: '8c7547f3dffbd826b608eaf4c3b589d8df95a1849df211c5b73783e3f3bc3907',
  }],
]);

// The preserved Windows manifest hashed these two files with CRLF. Also accept
// their exact b449855 Git blobs; do not normalize arbitrary working-tree bytes.
const GIT_BASELINE_HASHES = new Map([
  ['data/strings/ui.json', '503695eb70b3787a580af53f51900a13bef2c1ec04dca1fd28ff571664baebb8'],
  ['data/strings/vi.json', '0eb02436b0d6e7809dd335331ed5fb34c1dac1df182c049abed9faa7fbcd8f01'],
]);

function hasPinnedBaseline(manifest) {
  const tree = manifest?.sourceTrees?.data;
  return manifest?.revision?.head === REVISION && manifest.content?.hash === MANIFEST_HASH &&
    tree?.hash === MANIFEST_HASH && Array.isArray(tree.files) &&
    manifest.content.fileCount === tree.files.length && tree.fileCount === tree.files.length &&
    tree.files.every((file) => /^data\/[\w./-]+\.json$/.test(file?.path) && /^[0-9a-f]{64}$/.test(file?.sha256)) &&
    project.aggregateHash(tree.files) === MANIFEST_HASH;
}

function blobHash(objectId) {
  try {
    const bytes = execFileSync('git', ['cat-file', 'blob', objectId], {
      cwd: project.ROOT, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return project.sha256(bytes);
  } catch (e) {
    return null;
  }
}

function checkGit(problems) {
  const index = project.git(['diff-index', '--cached', '--raw', '--no-abbrev', '--no-renames', '-z', REVISION, '--', 'data']);
  const worktree = project.git(['diff-files', '--raw', '--no-renames', '-z', '--', 'data']);
  if (index === null || worktree === null) {
    problems.push({ ref: 'data', message: `could not check the Git index and working tree against ${REVISION}` });
    return;
  }

  const staged = index.split('\0');
  for (let i = 0; i < staged.length - 1; i += 2) {
    const file = staged[i + 1];
    const [oldMode, newMode, , blob, status] = staged[i].split(' ');
    const approved = APPROVED.get(file);
    if (!approved || status !== 'M' || oldMode !== ':100644' || newMode !== '100644' || blobHash(blob) !== approved.after) {
      problems.push({ ref: file, message: `unapproved Git index change relative to ${REVISION}` });
    }
  }

  // Byte hashes detect additions, removals and edits; also reject Git file type
  // or mode changes even if they leave the readable bytes unchanged.
  const unstaged = worktree.split('\0');
  for (let i = 0; i < unstaged.length - 1; i += 2) {
    const file = unstaged[i + 1];
    const [oldMode, newMode, , , status] = unstaged[i].split(' ');
    if (status === 'T' || (status === 'M' && oldMode.slice(1) !== newMode)) {
      problems.push({ ref: file, message: 'unapproved working-tree Git file type or mode change' });
    }
  }
}

function checkSourceIntegrity(files, manifest) {
  const problems = [];
  if (!hasPinnedBaseline(manifest)) {
    problems.push({ ref: 'source-manifest.json', message: `missing or invalid immutable data manifest for ${REVISION} (SHA-256 ${MANIFEST_HASH})` });
  } else {
    const current = new Map(files.map(({ path, sha256 }) => [path, sha256]));
    for (const { path, sha256 } of manifest.sourceTrees.data.files) {
      const actual = current.get(path);
      current.delete(path);
      const approved = APPROVED.get(path);
      const expected = approved ? approved.after : sha256;
      if (approved && approved.before !== sha256) {
        problems.push({ ref: path, message: `approved change expects original SHA-256 ${approved.before}, but the manifest records ${sha256}` });
      }
      if (actual === undefined) {
        problems.push({ ref: path, message: 'missing data file' });
      } else if (actual !== expected && (approved || actual !== GIT_BASELINE_HASHES.get(path))) {
        problems.push({ ref: path, message: `expected ${approved ? 'approved' : 'baseline'} SHA-256 ${expected}, found ${actual}` });
      }
    }
    for (const path of current.keys()) problems.push({ ref: path, message: 'unexpected data file' });
    checkGit(problems);
  }
  return {
    revision: REVISION,
    baselineSha256: MANIFEST_HASH,
    approvedChanges: Array.from(APPROVED, ([path, change]) => ({ path, ...change })),
    ok: problems.length === 0,
    problems,
  };
}

module.exports = { checkSourceIntegrity };
