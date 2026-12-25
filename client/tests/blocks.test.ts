import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explainBlocks } from '../src/blocks.ts'

test('for explica pasos y valores de una cabecera literal sin ejecutar código',()=>{
 const [b]=explainBlocks('let suma=0;\nfor(let i=0;i<4;i++){\n suma+=i;\n}', 'js','index.js')
 assert.equal(b.start,2);assert.equal(b.end,4)
 assert.match(b.example!,/0, 1, 2, 3/)
 assert.match(b.steps.join(' '),/Actualiza suma/)
})
test('métodos, ramas y ciclos anidados distinguen texto de código',()=>{
 const list=explainBlocks('// if (false) {}\nconst msg="while(x){}";\nwhile(queue.length){\n if(done)break;\n queue.shift();\n}\nconst output=items.filter(x=>x.ok).map(x=>x.name);','ts','data.ts')
 assert.deepEqual(list.map(b=>b.kind),['while','if','.map','.filter'])
 assert.equal(list[0].end,6)
 assert.match(list[2].steps.join(' '),/x.name/)
})
test('Python y GDScript respetan la sangría de cada bloque',()=>{
 for(const lang of ['py','gd'] as const){
 const list=explainBlocks('# while true:\nfor item in queue:\n  if item:\n    print(item)\nprint(0)',lang,'test.'+lang)
 assert.deepEqual(list.map(b=>[b.kind,b.start,b.end]),[['for',2,4],['if',3,4]])
 }
})
test('sin contar vueltas cuando el límite depende de datos',()=>{
 const list=explainBlocks('for(let i=0;i<items.length;i++) log(i);','js','main.js')
 assert.equal(list[0].example,undefined)
})
