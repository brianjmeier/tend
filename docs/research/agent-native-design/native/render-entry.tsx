import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {extras} from './extras';
import {KitSheet} from '../../../../packages/kit/src/KitSheet';
const result={light:renderToStaticMarkup(createElement(KitSheet,{appearance:'light'})),dark:renderToStaticMarkup(createElement(KitSheet,{appearance:'dark'}))};
await Bun.write('docs/research/agent-native-design/native/specimens.json',JSON.stringify(result));
console.log(Object.fromEntries(Object.entries(result).map(([k,v])=>[k,v.length])));

await Bun.write('docs/research/agent-native-design/native/extras.json',JSON.stringify(extras.map(({node,...meta})=>({...meta,html:renderToStaticMarkup(node)}))));
