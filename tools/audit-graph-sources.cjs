'use strict';
// Cross-checks analysis/graph.json against a separate acorn pass over the .gs sources.
// Usage: node tools/audit-graph-sources.cjs   (exits 1 if a statically resolvable local call has no edge)
process.chdir(require('node:path').join(__dirname,'..'));
{
const fs=require('fs'),cp=require('child_process');const acorn=require('acorn');
const g=require('../analysis/graph.json');const R='4071a8f31a2fdf9d5511aa86099a28dae316aed0';
const files=cp.execSync('git ls-files "*.gs"').toString().trim().split('\n');
const ids=new Set(g.nodes.map(n=>n.id));
console.log('gs files',files.length,'nodes',g.nodes.length,'dupNodeIds',g.nodes.length-ids.size,'edges',g.edges.length,'dupEdges',g.edges.length-new Set(g.edges.map(e=>[e.type,e.from,e.to,e.file,e.start,e.end,e.line,e.column].join('|'))).size,'dangling',g.edges.filter(e=>!ids.has(e.from)||!ids.has(e.to)).length);
console.log('pinned revision differs in gs:',JSON.stringify(cp.execSync('git diff --name-only '+R+' HEAD -- "*.gs"').toString()));
const src={},calls=new Map();
for(const f of files){const s=fs.readFileSync(f,'utf8');src[f]=s;const ast=acorn.parse(s,{ecmaVersion:'latest',sourceType:'script',locations:true});
 (function walk(n){if(!n||typeof n.type!=='string')return;if(n.type==='CallExpression'||n.type==='NewExpression')calls.set(f+':'+n.start+':'+n.end,{f,n});for(const k in n){const v=n[k];if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v.type==='string')walk(v)}})(ast)}
const bad={line:[],column:[],callee:[],missingFile:[],noSite:[]};const covered=new Set();
const lineOf=(s,i)=>s.slice(0,i).split('\n').length;
for(const e of g.edges){if(!e.file){bad.noSite.push(e);continue}const s=src[e.file];if(!s){bad.missingFile.push(e);continue}const L=s.split('\n');
 if(!(e.line>=1&&e.line<=L.length))bad.line.push(e);
 if(e.start!=null){if(lineOf(s,e.start)!==e.line)bad.line.push(e);if(e.column!=null&&e.start-(s.lastIndexOf('\n',e.start-1)+1)!==e.column)bad.column.push(e);
  if(e.type==='CALL'||e.type==='MEMBER_CALL'){covered.add(e.file+':'+e.start+':'+e.end);const c=calls.get(e.file+':'+e.start+':'+e.end);const name=e.to.startsWith('fn:')?e.to.slice(3):null;
   if(!c)bad.callee.push(e);else if(e.type==='CALL'&&name){const cal=s.slice(c.n.callee.start,c.n.callee.end);if(cal!==name)bad.callee.push({...e,cal})}}
  else covered.add(e.file+':'+e.start+':'+e.end)}}
console.log('edges without file',bad.noSite.length,'bad file',bad.missingFile.length,'bad line',bad.line.length,'bad column',bad.column.length,'CALL/MEMBER not a matching call node',bad.callee.length,bad.callee.slice(0,3));
const un=[...calls].filter(([k])=>!covered.has(k));const by={};for(const[,{f,n}]of un){const c=n.callee;const kind=n.type+':'+c.type+(c.type==='Identifier'?':'+c.name:'');by[kind]=(by[kind]||0)+1}
console.log('call expressions',calls.size,'without edge',un.length,Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,30));
let d=0,db=[];for(const n of g.nodes)for(const x of n.definitions||[]){d++;const l=(src[x.file]||'').split('\n')[x.line-1]||'';if(!l.includes(x.name))db.push([x.file,x.line,x.name,l.trim()])}
console.log('definitions',d,'line lacks name',db.length,db.slice(0,4));
}
{
const fs=require('fs'),cp=require('child_process');const acorn=require('acorn');
const g=require('../analysis/graph.json');const has=new Set(g.edges.filter(e=>e.start!=null).map(e=>e.file+':'+e.start+':'+e.end));
const isFn=n=>n&&/Function/.test(n.type);const isScope=n=>/Function/.test(n.type)||n.type==='BlockStatement'||n.type==='Program';
const out=[];
for(const f of cp.execSync('git ls-files "*.gs"').toString().trim().split('\n')){const s=fs.readFileSync(f,'utf8');const ast=acorn.parse(s,{ecmaVersion:'latest',locations:true});
 const decls=scope=>{const m=new Map();if(isFn(scope))for(const p of scope.params){const id=p.type==='AssignmentPattern'?p.left:p;if(id.type==='Identifier')m.set(id.name,'param')}
  const body=scope.type==='Program'||scope.type==='BlockStatement'?scope.body:[];for(const st of body){if(st.type==='FunctionDeclaration')m.set(st.id.name,'fn');if(st.type==='VariableDeclaration')for(const d of st.declarations)if(d.id.type==='Identifier')m.set(d.id.name,isFn(d.init)?'fn':'var')}return m};
 (function walk(n,stack){if(!n||typeof n.type!=='string')return;if(isScope(n))stack=[...stack,{n,m:decls(n)}];
  if(n.type==='CallExpression'&&n.callee.type==='Identifier'){for(let i=stack.length-1;i>=0;i--){const k=stack[i].m.get(n.callee.name);if(k){if(stack[i].n.type!=='Program'&&!has.has(f+':'+n.start+':'+n.end))out.push({f,line:n.loc.start.line,name:n.callee.name,k});break}}}
  for(const key in n){const v=n[key];if(Array.isArray(v))v.forEach(x=>walk(x,stack));else if(v&&typeof v.type==='string')walk(v,stack)}})(ast,[])}
const by={};for(const x of out)by[x.k]=(by[x.k]||0)+1;console.log('local calls without edge',out.length,by);if(out.some(x=>x.k==='fn'))process.exitCode=1;
const fnc=out.filter(x=>x.k==='fn');console.log('distinct local functions',new Set(fnc.map(x=>x.f+':'+x.name)).size,'files',new Set(fnc.map(x=>x.f)).size);console.log(fnc.slice(0,5).map(x=>x.f+':'+x.line+' '+x.name+'()'));
}
