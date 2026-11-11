const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('src/soundlib/review.html', 'utf8');
assert(!html.includes('???'), 'Russian UI text must survive Windows encoding');
assert(html.includes('\u041e\u0446\u0435\u043d\u043a\u0430 \u043c\u043e\u0434\u0435\u043b\u0438'));
const handlers = {};
const nodes = new Map();
const calls = [];
const context = vm.createContext({
  document: {
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, {addEventListener(){}, paused: true, play(){calls.push('play'); return Promise.resolve();}, pause(){calls.push('pause');}});
      return nodes.get(id);
    },
    addEventListener(event, handler) { handlers[event] = handler; }
  },
  window: {addEventListener(){}},
  fetch() { return new Promise(() => {}); },
  confirm() {return false;},
  calls
});
vm.runInContext(html.split('<script>')[1].split('</script>')[0], context);
vm.runInContext("list=[{}]; save=n=>calls.push(n); edit=()=>calls.push('edit'); move=n=>calls.push('move'+n); render=()=>calls.push('render');",context);
function key(key, code, tag='SELECT') {
  let prevented = false;
  handlers.keydown({key, code, target:{tagName:tag}, preventDefault(){prevented=true;}});
  return prevented;
}
for (const k of ['1','2','e','E','ArrowLeft','ArrowRight']) assert(key(k,k));
assert.deepEqual(calls,[1,-1,'edit','edit','move-1','move1']);
assert.equal(key('ArrowDown','ArrowDown'),false);
assert.equal(key(' ','Space','INPUT'),false);
assert(key(' ','Space'));
assert.equal(calls.at(-1),'play');
vm.runInContext('dirty=true;',context);
assert(key('Escape','Escape'));
assert.equal(calls.at(-1),'play','canceling discard must retain edits');
console.log('Review shortcuts, select navigation, dirty Escape and UTF-8 checks passed');
