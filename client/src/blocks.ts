import { parse } from '@babel/parser'
import type { Node, Statement, ForStatement } from '@babel/types'
import type { Lang } from './analyze.ts'

export type Block = {
  kind: string
  start: number
  end: number
  title: string
  steps: string[]
  example?: string
}
const compact = (text: string) => {
  const s = text.trim().replace(/\s+/g,' ')
  return s.length > 80 ? s.slice(0,77) + '…' : s
}
const limit = 200

function counterExample(n: ForStatement) {
  const init = n.init, test = n.test, next = n.update
  if (init?.type !== 'VariableDeclaration' || init.declarations.length!==1 ||
      test?.type !== 'BinaryExpression' || next?.type !== 'UpdateExpression') return
  const {id,init:first} = init.declarations[0]
  if (id.type !== 'Identifier' || first?.type !== 'NumericLiteral' || test.left.type!=='Identifier' ||
      test.right.type !== 'NumericLiteral' || next.argument.type!=='Identifier' ||
      test.left.name!==id.name || next.argument.name!==id.name) return
  const end = test.right.value
  const checks: Record<string,(a:number)=>boolean> = {'<': a=>a<end, '<=': a=>a<=end, '>': a=>a>end, '>=': a=>a>=end}
  const check = checks[test.operator]
  if (!check) return
  const numbers:number[] = []
  let i = first.value
  while (check(i) && numbers.length < 5) { numbers.push(i); i+=next.operator==='++'?1:-1 }
  if (!numbers.length) return 'La condición inicial es falsa. Se omite el cuerpo.'
  return 'Si el cuerpo no altera el recorrido, ' + id.name + ' toma los valores ' + numbers.join(', ') + (check(i)?'…':'.')
}

const methods: Record<string, [string,string]> = {
  map:['Transforma los elementos de ','Crea un arreglo con los valores devueltos, en el orden de origen.'],
  flatMap:['Transforma los elementos de ','Une los resultados y aplana un nivel de arreglos.'],
  filter:['Selecciona elementos de ','Conserva los que cumplen la condición.'],
  reduce:['Acumula los elementos de ','El resultado de cada paso pasa al siguiente como acumulador.'],
  forEach:['Recorre los elementos de ','Aplica la operación a cada elemento. No recoge los valores devueltos.'],
  some:['Busca una coincidencia en ','Se detiene al encontrar un resultado verdadero. Si no lo encuentra, devuelve false.'],
  every:['Comprueba los elementos de ','Se detiene en el primer resultado falso. Si no lo encuentra, devuelve true.'],
  find:['Busca el primer elemento de ','Devuelve la primera coincidencia o undefined si no hay ninguna.'],
}

function jsBlocks(source:string,lang:Lang,filename:string) {
  const program=parse(source,{sourceType:'unambiguous',plugins:[...(lang==='ts'?['typescript' as const]:[]),...(/\.[jt]sx$/.test(filename)||lang==='js'?['jsx' as const]:[])],attachComment:false}).program
  const results:Block[]=[]
  const text=(v:Node)=>compact(source.slice(v.start!,Math.min(v.end!,v.start!+320)))
  function actions(body:Statement){
    const statements=body.type==='BlockStatement'?body.body:[body]
    const details = statements.slice(0,8).map(s=>{
      if(s.type==='IfStatement'){
        const branch=s.consequent.type==='BlockStatement'?s.consequent.body[0]:s.consequent
        if(branch?.type==='BreakStatement')return 'Si se cumple '+text(s.test)+', sale del ciclo.'
        if(branch?.type==='ContinueStatement')return 'Si se cumple '+text(s.test)+', pasa a la siguiente vuelta.'
        if(branch?.type==='ReturnStatement')return 'Si se cumple '+text(s.test)+', sale de la función.'
        return 'Comprueba '+text(s.test)+' y, si se cumple, ejecuta '+text(s.consequent)+'.'
      }
      if(s.type==='VariableDeclaration'){
        const v=s.declarations[0]
        if(v?.init?.type==='CallExpression'){
          const callee=v.init.callee
          if(callee.type==='MemberExpression' && !callee.computed && callee.property.type==='Identifier'&&
             callee.object.type==='CallExpression'&&callee.object.callee.type==='Identifier'&&callee.property.name==='filter'){
            return 'Filtra lo que devuelve '+text(callee.object.callee)+' y lo guarda en '+text(v.id)+'.'
          }
          return 'Guarda en '+text(v.id)+' el resultado de '+text(callee)+'.'
        }
        if(v?.init)return 'Inicializa '+text(v.id)+' con '+text(v.init)+'.'
      }
      if(s.type==='ForOfStatement')return 'Recorre '+text(s.right)+' en un ciclo interno.'
      if(s.type==='ForStatement'||s.type==='WhileStatement')return 'Entra en un ciclo interno en la línea '+s.loc!.start.line+'.'
      if(s.type==='ReturnStatement') return 'Sale de la función'+(s.argument?' con '+text(s.argument):'')+'.'
      if(s.type==='ExpressionStatement' && s.expression.type==='AssignmentExpression'){
        const a=s.expression
        if(a.operator==='+=')return 'Actualiza '+text(a.left)+' con += y '+text(a.right)+'.'
        if(a.operator==='=')return 'Asigna '+text(a.right)+' a '+text(a.left)+'.'
      }
      return 'Ejecuta '+text(s).replace(/;$/,'')+'.'
    })
    if(statements.length>8)details.push('El bloque continúa en la línea '+statements[8].loc!.start.line+'.')
    return details
  }
  const pending:Node[]=[program]
  while(pending.length && results.length<limit){
    const n=pending.pop()!
    const add=(kind:string,title:string,steps:string[],example?:string)=>{
      results.push({kind,title,steps,example,start:n.loc!.start.line,end:n.loc!.end.line})
    }
    switch(n.type){
      case 'ForStatement':
        add('for','Repite un bloque'+(n.test?' mientras se cumpla '+text(n.test):' sin condición en la cabecera'),[
          ...(n.init?['Empieza con '+text(n.init).replace(/^(let|const|var)\s+/,'')+'.']:[]),
          ...actions(n.body),
          ...(n.update?['Al terminar cada vuelta aplica '+text(n.update)+'.']:[]),
          n.test?'Sale cuando '+text(n.test)+' sea falsa.':'Busca una salida explícita como break o return.'
        ],counterExample(n))
        break
      case 'ForOfStatement':
      case 'ForInStatement':{
        const item=text(n.left).replace(/^(const|let|var)\s+/,'')
        add(n.type==='ForOfStatement'?'for…of':'for…in','Recorre '+text(n.right),[
          'Asigna a '+item+(n.type==='ForOfStatement'?' cada valor del iterable.':' cada clave enumerable.'),
          ...actions(n.body),'El recorrido normal termina al agotarse los elementos.'
        ])
        break
      }
      case 'WhileStatement':
      case 'DoWhileStatement':
        add(n.type==='WhileStatement'?'while':'do…while','Repite mientras se cumpla '+text(n.test),[
          n.type==='WhileStatement'?'Evalúa la condición antes de entrar. Puede omitir el bloque.':'Ejecuta el cuerpo al menos una vez.',
          ...actions(n.body),
          'Vuelve a comprobar '+text(n.test)+'. Sale si es falsa o si se interrumpe el ciclo.'
        ])
        break
      case 'IfStatement':
        add('if','Decide según '+text(n.test),[
          'Si se cumple, ejecuta '+text(n.consequent)+'.',
          n.alternate?'En caso contrario, ejecuta '+text(n.alternate)+'.':'Si no se cumple, omite este bloque.'
        ])
        break
      case 'TryStatement':
        add('try','Ejecuta un bloque con manejo de errores',[
          ...actions(n.block),
          ...(n.handler?['Si se lanza un error, ejecuta '+text(n.handler.body)+'.']:[]),
          ...(n.finalizer?['Al salir ejecuta '+text(n.finalizer)+', incluso si hubo un error.']:[])
        ])
        break
      case 'CallExpression':
      case 'OptionalCallExpression':{
        const callee=n.callee
        if((callee.type!=='MemberExpression'&&callee.type!=='OptionalMemberExpression')||callee.computed||callee.property.type!=='Identifier')break
        const name=callee.property.name,fn=n.arguments[0]
        if(!Object.hasOwn(methods,name)||!fn)break
        const [verb,finish]=methods[name]
        const sequence=fn.type==='ArrowFunctionExpression'||fn.type==='FunctionExpression'
          ? ['Recibe '+(fn.params.map(text).join(', ')||'los argumentos que usa la función')+'.',
             ...(fn.body.type==='BlockStatement'?actions(fn.body):['Evalúa '+text(fn.body)+'.'])]
          : ['Aplica la función '+text(fn)+'.']
        if(name==='reduce'&&n.arguments[1])sequence.unshift('Acumulador inicial de '+text(n.arguments[1])+'.')
        add('.'+name,verb+text(callee.object),[...sequence,finish])
        break
      }
    }
    for(const value of Object.values(n)){
      if(!value||typeof value!=='object')continue
      if(Array.isArray(value)){
        for(const child of value)if(child?.type)pending.push(child)
      }else if('type' in value && typeof value.type==='string')pending.push(value as Node)
    }
  }
  return results.sort((a,b)=>a.start-b.start||b.end-a.end)
}

function indentedBlocks(source:string){
  const rows=source.split(/\r?\n/)
  const results:Block[]=[]
  let triple=''
  const lines=rows.map(row=>{
    let masked=''
    for(let j=0;j<row.length;j++){
      const c=row[j]
      if(triple){if(row.startsWith(triple,j)){triple='';j+=2}continue}
      if(c==='#')break
      if(c==="'"||c==='"'){
        if(row.startsWith(c.repeat(3),j)){triple=c.repeat(3);j+=2;continue}
        masked+='…'
        while(++j<row.length && row[j]!==c)if(row[j]==='\\')j++
      }else masked+=c
    }
    return masked.trimEnd()
  })
  for(let i=0;i<lines.length&&results.length<limit;i++){
    const m=lines[i].match(/^(\s*)(for|while|if)\s+(.+):$/)
    if(!m)continue
    const [,prefix,kind,condition]=m
    let last=i, first=-1
    for(let j=i+1;j<lines.length;j++){
      if(!lines[j])continue
      if(lines[j].search(/\S/)<=prefix.length)break
      if(first<0)first=j
      last=j
    }
    if(first<0)continue
    const body='El bloque empieza con '+compact(rows[first])+'.'
    const parts=condition.match(/^(.+?)\s+in\s+(.+)$/)
    const title=kind==='for'&&parts?'Recorre '+parts[2]:(kind==='while'?'Repite mientras se cumpla ':'Comprueba ')+compact(condition)
    const steps=kind==='for'&&parts?['Asigna cada valor a '+parts[1]+'.',body,'Sale al agotar el recorrido o al interrumpirlo.']
      :kind==='while'?['Evalúa la condición antes de entrar.',body,'Repite hasta que la condición sea falsa o se interrumpa el ciclo.']
      :['Entra solo si se cumple la condición.',body]
    results.push({kind,title,steps,start:i+1,end:last+1})
  }
  return results
}

export function explainBlocks(source:string,lang:Lang,filename:string) {
  if(lang==='py'||lang==='gd')return indentedBlocks(source)
  if(lang==='js'||lang==='ts')return jsBlocks(source,lang,filename)
  return []
}

