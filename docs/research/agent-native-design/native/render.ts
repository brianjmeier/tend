import {createRequire} from 'node:module';
const require=createRequire('/Users/brianmeier/dev/tend/package.json');
const result=await Bun.build({entrypoints:['./docs/research/agent-native-design/native/render-entry.tsx'],target:'bun',outdir:'docs/research/agent-native-design/native/.generated',plugins:[{name:'existing-dependencies',setup(build){build.onResolve({filter:/^[^./]/},args=>{if(args.path.startsWith('node:')||args.path==='bun')return;return {path:require.resolve(args.path)}})}}]});
if(!result.success)throw new Error(result.logs.join('\n'));
await import(result.outputs[0].path);
