import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

process.chdir(path.resolve(import.meta.dirname, '..'));
const target = '/Applications/OpenDuet Desktop.app';
const stage = path.resolve('../releases/local/OpenDuet Desktop-darwin-arm64/OpenDuet Desktop.app');
const backup = path.resolve('../releases/previous-desktop.app');
const stamp = '../releases/installed.sha256';
const roots = ['../duet-agent','src','public','electron','native','scripts','extensions','mobile','third-party','index.html','vite.config.js','package.json','package-lock.json',
  ...['bin','packages','profile','package.json','package-lock.json'].map(x=>'../harness/'+x)];
const log = message => console.log(new Date().toISOString(), message);
function snapshot() {
  const hash = createHash('sha256');
  function visit(file) {
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(file).sort()) {
        if (!['.build','build','node_modules','.DS_Store','.swiftpm'].includes(entry)) visit(path.join(file,entry));
      }
    } else hash.update(JSON.stringify([file,stat.size,stat.mtimeMs]));
  }
  for (const root of roots) visit(root);
  return hash.digest('hex');
}
function update() {
  const revision = snapshot();
  if (fs.existsSync(target) && fs.existsSync(stamp) && fs.readFileSync(stamp,'utf8') === revision) return;
  log('Building '+revision.slice(0,12));
  const run = (cmd,...args) => execFileSync(cmd,args,{stdio:'inherit',env:{...process.env,OPENDUET_STAGE:stage,OPENCLAUDE_SIGN_IDENTITY:'-'}});
  run('npm','run','build');
  run('npm','run','build:native');
  run('npm','run','package:local');
  const id = app => execFileSync('plutil',['-extract','CFBundleIdentifier','raw',app+'/Contents/Info.plist'],{encoding:'utf8'}).trim();
  if (id(stage)!=='local.openduet.desktop' || (fs.existsSync(target) && id(target)!==id(stage))) throw Error('Unexpected bundle ID');
  if (snapshot() !== revision) { log('Sources changed during build'); return; }
  if (fs.existsSync(target)) {
    if (fs.existsSync(backup)) {
      if (id(backup)!==id(stage)) throw Error('Unexpected backup');
      fs.rmSync(backup,{recursive:true});
    }
    fs.renameSync(target,backup);
  }
  try { fs.renameSync(stage,target); }
  catch (err) { if (fs.existsSync(backup)) fs.renameSync(backup,target); throw err; }
  fs.writeFileSync(stamp,revision);
  log('Installed '+revision.slice(0,12));
}
update();
