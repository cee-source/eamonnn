const V=require('../villagetown.js'); const {makeGame}=require('./gamesim.js');
const g=makeGame({rdReal:2,perChunkMs:900}); g.tick(3); g.E.handle(['all']); g.tick(2400);
let shown=null; // the env has no panel in this test: the report goes to chat lines
g.E.handle(['report']); const rep=g.said.slice(-1)[0]; console.log(rep.split('\n').slice(0,22).join('\n')); console.log('... (' + rep.split('\n').length + ' lines in total)');
