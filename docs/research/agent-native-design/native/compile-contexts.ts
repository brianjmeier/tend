import {createRequire} from 'node:module';
const require=createRequire('/Users/brianmeier/dev/tend/package.json');
const {compile}=await import(require.resolve('tailwindcss'));
const source=await Bun.file('packages/kit/src/design-system.css').text();
const fixtures=await Bun.file('docs/research/agent-native-design/native/.generated/context-fixtures.json').json();
const candidates=[...new Set(fixtures.flatMap((f:any)=>[...f.html.matchAll(/class="([^"]+)"/g)].flatMap((m:any)=>m[1].split(/\s+/))))];
const compiler=await compile(source.replace(/@font-face\s*\{[\s\S]*?\}/g,'').replace(/:root\[data-appearance="dark"\]/g,'[data-appearance="dark"]'),{base:process.cwd(),loadStylesheet:async(id:string,base:string)=>({path:require.resolve(id),base,content:await Bun.file(require.resolve(id)).text()})});
await Bun.write('docs/research/agent-native-design/native/.generated/context-payload.json',JSON.stringify({fixtures,css:compiler.build(candidates)}));
console.log('Compiled production context styles for '+fixtures.length+' fixtures');
