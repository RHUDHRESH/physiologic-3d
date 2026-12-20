import {readFileSync,writeFileSync} from 'node:fs'
const file = name => new URL(name,import.meta.url)
const read = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const wrap = (name, expose) => {
  const body = read(name+'.mjs').replace(/^export /gm,'').replace(/^import .*$/gm,'')
  return '(()=>{\n'+body+'\nreturn {'+expose+'}\n})()'
}
const js = `'use strict';
const {preset,tasks} = ${wrap('engine','preset,tasks')};
const {experiment} = ${wrap('learn','experiment')};
/* UI */
${wrap('learn-ui','')};`
new Function(js)
const html = read('learn-template.txt').replace('/* STYLE */',()=>read('learn.css'))
  .replace('/* SCRIPT */',()=>js.replace(/<\/script/gi,'<\\/script'))
writeFileSync(file('Learn.html'),html)
console.log('Learn.html',Buffer.byteLength(html),'bytes')
