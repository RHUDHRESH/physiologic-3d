#!/usr/bin/env node
import {Server} from '@modelcontextprotocol/sdk/server/index.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {ListToolsRequestSchema, CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js'
import {Resvg} from '@resvg/resvg-js'
import Ajv from 'ajv'
import {randomUUID,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,lstatSync} from 'node:fs'
import {makeVision,verifyVision} from '../release/vision-maker.mjs'
import {visionFiles,visionGrade} from '../release/vision-kit.mjs'
import {zipStore} from '../release/zip.mjs'
import {makeFloor,floorSchema} from './floor.mjs'
import {makeArm,verifyArm,armSchema,previewArm} from './arm.mjs'

const root=resolve(process.env.PHYSIOLOGIC_OUTPUT||fileURLToPath(new URL('../orders-local/mcp',import.meta.url)))
const server=new Server({name:'physiologic-3d',version:'1.0.0'},{capabilities:{tools:{}}})
const validator=new Ajv({strict:true,allErrors:false,ownProperties:true})
const tools=[],handlers=new Map()
const integer=(minimum,maximum,value,description)=>({type:'integer',minimum,maximum,default:value,description})
const object=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const visionSchema=object({
 family:{type:'string',enum:['right','higher','count','clearance','occlusion','nearest','mixed'],default:'mixed',description:'Test orientation, relative height, counting, jaw opening, obstruction, nearest part or all six.'},
 count:integer(1,500,12,'Questions'), seed:integer(0,999999,42,'Reproducible layout seed'),
 angle:integer(-90,90,0,'View rotation in degrees'),spread:integer(0,90,30,'Maximum random rotation either side, clipped to ±90°'),
 objects:integer(2,8,5,'Parts on the bench'),tolerance:integer(0,50,10,'Tie margin in mm for right and higher'),
 grip:integer(10,100,65,'Gripper opening in mm'),lighting:{type:'boolean',default:true,description:'Vary diagram lighting'}
})
const engines={
 arm:{schema:armSchema,make:makeArm,check:verifyArm,description:'Two planar links, vertical stroke and wrist yaw. Test reach, limits, jaw fit, sampled obstruction or the combined pick. This is a geometric exercise only. No machine control, grip forces or continuous collision guarantees.'},
 vision:{schema:visionSchema,make:makeVision,check:verifyVision,description:'Calibrated drawings for robot perception with configurable viewing angle, lighting and part count.'},
 floor:{schema:floorSchema,make:makeFloor,check:row=>row.meta.verified===true,description:'Warehouse or workcell test. Combine reach, visibility, sizing, placement and other thresholds with rules and minimum.'}
}
for(const engine of Object.values(engines))engine.validate=validator.compile(engine.schema)
function requireValid(check,value){
 if(!check(value))throw Error('Invalid settings. '+validator.errorsText(check.errors,{dataVar:'input'}))
}
function tool(name,description,inputSchema,fn,readOnly=true){
 const check=validator.compile(inputSchema)
 tools.push({name,description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:false,idempotentHint:readOnly,openWorldHint:false}})
 handlers.set(name,input=>{requireValid(check,input);return fn(input)})
}
function reply(data,extra=[]){return {content:[{type:'text',text:JSON.stringify(data,null,2)},...extra]}}
function produce(kind,input){
 if(!Object.hasOwn(engines,kind))throw Error('Unknown generator.')
 const engine=engines[kind]
 requireValid(engine.validate,input)
 const run=engine.make(input)
 if(!run.rows.length||run.rows.length!==run.spec.count||new Set(run.rows.map(r=>r.id)).size!==run.rows.length||!run.rows.every(r=>engine.check(r)))throw Error('Verification failed. No files issued.')
 return run
}
function picture(row){
 return new Resvg(row.svg,{fitTo:{mode:'width',value:1000},font:{defaultFontFamily:'Arial'}}).render().asPng()
}
const hash=data=>createHash('sha256').update(data).digest('hex')
const names={blind:'test.zip',private:'PRIVATE-key.zip',train:'PRIVATE-training.zip',csv:'PRIVATE-training-csv.zip',preview:'preview.png',report:'PRIVATE-report.json'}
function paths(id){
 const dir=join(root,id)
 return Object.fromEntries(Object.entries(names).map(([k,name])=>[k,join(dir,name)]))
}
function readLocal(path,limit){
 const file=lstatSync(path)
 if(!file.isFile()||file.size>limit)throw Error('Invalid file for this run.')
 return readFileSync(path)
}
function record(id){
 const dir=join(root,id)
 if(!lstatSync(dir).isDirectory())throw Error('Invalid run directory.')
 const files=paths(id),report=JSON.parse(readLocal(files.report,500000))
 if(report.runId!==id||report.version!==1)throw Error('Run report does not match.')
 const run=produce(report.kind,report.input)
 if(hash(JSON.stringify(run))!==report.fingerprint)throw Error('Regenerated tests differ from the report.')
 return {files,report,run}
}
const runId={type:'string',pattern:'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',minLength:36,maxLength:36}
const kinds=['blind','private','train','csv']
for(const [kind,engine] of Object.entries(engines)){
 tool('preview_'+kind,'Render the first test without writing files. '+engine.description,engine.schema,input=>{
  const run=kind==='arm'?previewArm(input,1):produce(kind,{...input,count:1}),row=run.rows[0]
  if(kind==='arm'&&!verifyArm(row))throw Error('Preview verification failed.')
  return reply({kind,question:row.question,settings:{...run.spec,count:input.count??engine.schema.properties.count.default},scope:engine.description},[{type:'image',mimeType:'image/png',data:picture(row).toString('base64')}])
 })
 tool('generate_'+kind,'Create local test, private key, labeled training ZIPs and quality report. Only share test.zip with a model being evaluated. '+engine.description,engine.schema,input=>{
  const start=performance.now(),run=produce(kind,input)
  const elapsedMs=+(performance.now()-start).toFixed(2)
  const id=randomUUID(),files=paths(id)
  const distribution={},seen=new Set()
  for(const row of run.rows){
   const d=distribution[row.meta.family]??={}
   d[row.answer]=(d[row.answer]||0)+1
   seen.add(hash(row.svg.replaceAll(row.id,'item')+'\n'+row.question))
  }
  const report={version:1,kind,input,settings:run.spec,runId:id,count:run.rows.length,checked:run.rows.length,distinctTests:seen.size,duplicateCount:run.rows.length-seen.size,distribution,elapsedMs,scope:engine.description,fingerprint:hash(JSON.stringify(run)),sha256:{}}
  if(run.stats)report.generation=run.stats
  mkdirSync(root,{recursive:true,mode:0o700})
  mkdirSync(join(root,id),{mode:0o700})
  function write(k,data){writeFileSync(files[k],data,{flag:'wx',mode:0o600})}
  for(const k of kinds){
   const zip=zipStore(visionFiles(run,k))
   write(k,zip)
   report.sha256[k]=hash(zip)
  }
  write('preview',picture(run.rows[0]))
  write('report',JSON.stringify(report,null,2))
  return reply({runId:id,kind,count:report.count,checked:report.checked,duplicates:report.duplicateCount,generation:run.stats,elapsedMs,files,notice:'Only test.zip is for blind evaluation. Keep labels, report and training data private. Generate a separate seed for training.'})
 },false)
}
tool('verify_run','Regenerate a local batch from its stored settings. Recheck its geometry and all four ZIP files byte for byte.',object({runId},['runId']),({runId})=>{
 const {run,report,files}=record(runId)
 for(const k of kinds){
  const expected=hash(zipStore(visionFiles(run,k)))
  if(report.sha256[k]!==expected||hash(readLocal(files[k],100000000))!==expected)throw Error('Verification failed for '+k+'.')
 }
 return reply({runId,verified:true,count:run.rows.length,scope:report.scope})
})
tool('grade_run','Grade predictions using a saved run. Omitted IDs count as misses. Only submit IDs and answer strings.',object({runId,predictions:{type:'array',maxItems:500,items:object({id:{type:'string',maxLength:60},prediction:{type:'string',minLength:1,maxLength:200}},['id','prediction'])}},['runId','predictions']),({runId,predictions})=>{
 const {run}=record(runId)
 return reply(visionGrade(run,predictions.map(p=>JSON.stringify(p)).join('\n')))
})
tool('inspect_test','Private review. Return one question, answer, measurements and picture after evaluation. Never use this tool to solve blind tests.',object({runId,index:integer(1,500,1,'One-based test index')},['runId']),({runId,index=1})=>{
 const {run}=record(runId),row=run.rows[index-1]
 if(!row)throw Error('Test index exceeds run size.')
 const {id,question,answer,meta}=row
 return reply({id,question,answer,meta},[{type:'image',mimeType:'image/png',data:picture(row).toString('base64')}])
})
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools}))
server.setRequestHandler(CallToolRequestSchema,async({params})=>{
 try{
  const fn=handlers.get(params.name)
  if(!fn)throw Error('Unknown tool.')
  return fn(params.arguments??{})
 }catch(e){
  return {isError:true,content:[{type:'text',text:e.code==='ENOENT'?'Run or file not found.':e.message}]}
 }
})
export function connectFactory(transport){return server.connect(transport)}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await connectFactory(new StdioServerTransport())
