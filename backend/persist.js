const fs = require("fs");
const path = require("path");

function readJsonFile(filePath, label) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw new Error(`Could not read ${label} at ${filePath}: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${label} at ${filePath} is not valid JSON`);
  }
}

/**
 * Write JSON via a temp file in the same directory, then rename.
 * Mode 0600 keeps local binding and snapshot files from being world-readable.
 */
function writeJsonAtomic(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Some filesystems ignore mode bits. The JSON is still written.
  }
}

module.exports = { readJsonFile, writeJsonAtomic };
