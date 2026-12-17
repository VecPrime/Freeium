// System Restore points through the real Windows APIs.
const { ps, q, json } = require('./ps');
const store = require('./store');

async function list() {
  const r = await ps("$r=@(Get-ComputerRestorePoint -ErrorAction SilentlyContinue|ForEach-Object{[pscustomobject]@{seq=[int]$_.SequenceNumber;name=$_.Description;time=[Management.ManagementDateTimeConverter]::ToDateTime($_.CreationTime).ToString('s')}});ConvertTo-Json -InputObject $r -Compress");
  if (!r.ok) return r;
  const meta = store.sect('rp');
  const pts = (json(r, []) || []).sort((a, b) => b.seq - a.seq).map((p) => Object.assign({ d: '', g: [], c: '#c4f53c' }, meta[p.seq] || {}, p));
  return { ok: true, points: pts };
}
async function create(name, meta) {
  const nm = String(name || 'Freeium restore point').slice(0, 120);
  const k = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore";
  const r = await ps(`Enable-ComputerRestore -Drive "$env:SystemDrive\\";$k='${k}';$old=$null;try{$old=(Get-ItemProperty $k -ErrorAction Stop).SystemRestorePointCreationFrequency}catch{};Set-ItemProperty $k -Name SystemRestorePointCreationFrequency -Value 0 -Type DWord;try{Checkpoint-Computer -Description ${q(nm)} -RestorePointType MODIFY_SETTINGS}finally{if($old -ne $null){Set-ItemProperty $k -Name SystemRestorePointCreationFrequency -Value $old -Type DWord}else{Remove-ItemProperty $k -Name SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue}}`, { timeout: 300000 });
  if (!r.ok) return { ok: false, error: /disabled|turned off/i.test(r.error) ? 'System Protection is turned off for this drive' : r.error };
  const l = await list();
  if (l.ok && l.points[0]) { const p = l.points[0]; store.sect('rp')[p.seq] = { d: (meta && meta.d) || '', g: (meta && meta.g) || [], c: (meta && meta.c) || '#c4f53c' }; store.save(); return { ok: true, point: Object.assign({}, l.points[0], store.sect('rp')[p.seq]) }; }
  return { ok: true };
}
async function restore(seq) {
  const n = parseInt(seq, 10); if (!(n > 0)) return { ok: false, error: 'bad restore point' };
  const r = await ps(`Restore-Computer -RestorePoint ${n} -Confirm:$false`, { timeout: 120000 });
  return r.ok ? { ok: true } : r;
}
async function remove(seq) {
  const n = parseInt(seq, 10); if (!(n > 0)) return { ok: false, error: 'bad restore point' };
  const r = await ps(`Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class FzSR { [DllImport("srclient.dll")] public static extern int SRRemoveRestorePoint(int n); }
"@
$c=[FzSR]::SRRemoveRestorePoint(${n});Write-Output ('CODE:'+$c)`);
  if (!r.ok) return r;
  const code = +((r.out.match(/CODE:(\d+)/) || [])[1] || 1);
  if (code !== 0) return { ok: false, error: 'Windows could not delete it (code ' + code + ')' };
  delete store.sect('rp')[n]; store.save();
  return { ok: true };
}
module.exports = { list, create, restore, remove };
