// Run with node tests/aero.cjs. No network, account or device data is needed.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const {join} = require('node:path');
const window = {};
runInNewContext(readFileSync(join(__dirname,'../aero/workspace.js'),'utf8'), {window});
const api = window.RexAero;
const now = Date.parse('2026-12-14T22:10:00Z');
const records = [
  {type:'task',id:'open',status:'open',title:'Check rails',due:'2026-12-15'},
  {type:'task',id:'done',status:'done',title:'Closed item',due:'2026-12-14'},
  {type:'task',id:'later',status:'open',title:'Review drawings',due:'2026-12-16'}
];
function ask(question) {
  assert.ok(api.acceptsPlannerRequest(question));
  return api.plannerReply({question,now:new Date(now).toISOString(),timezone:'Asia/Kolkata',
    context:{records,calendar:[],memories:[]}},now);
}
const today = ask('Plan my day').text;
assert.match(today,/Check rails/);
assert.doesNotMatch(today,/Closed item|Review drawings/);
assert.match(ask('Plan tomorrow').text,/Review drawings/);
const reminder = ask('Remind me in 15 minutes to call home').actions[0];
assert.equal(reminder.type,'reminder');
assert.equal(Date.parse(reminder.due),now+15*60000);
assert.equal(ask('Add a task to check mounts').actions[0].title,'check mounts');
assert.doesNotMatch(api.markdown('<img src=x onerror=alert(1)>'),/<img/);
const source = {records:[
  {type:'project',id:'p',title:'Aero'},
  {type:'task',id:'t',title:'Check fit',projectId:'p'},
  {type:'note',id:'n',title:'Archive',archived:true}
]};
let next=0;
const imported=api.prepareImport(JSON.stringify(source),'workspace.json',()=>String(++next));
assert.equal(imported.records.length,2);
assert.equal(imported.records[1].projectId,imported.records[0].id);
assert.equal(imported.records[1].cloudAllowed,false);
source.records[1].projectId='missing';
assert.throws(()=>api.prepareImport(JSON.stringify(source),'workspace.json',()=>String(++next)));
console.log('Aero planner, rendering and record imports passed');
