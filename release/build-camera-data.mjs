import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {proofKit} from './proof-kit.mjs';
import {sensorFiles} from './sensor-dataset.mjs';
import {scoreProof} from './proof-score.mjs';
import {zipStore} from './zip.mjs';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const dir='../site/evidence/';
if(fs.existsSync(dir+'workspace.json')){
 const bytes=k=>fs.readFileSync(dir+k);
 const workspace=JSON.parse(bytes('workspace.json')),angles=JSON.parse(bytes('angles/index.json')),images={};
 for(const c of workspace.cases){
  const files=angles.cases[c.case_id].files;
  for(const key of [...Object.values(c.images),...Object.keys(files).filter(k=>/^(exo|wrist)_/.test(k)).map(k=>'angles/'+files[k].path)])images[key]=bytes(key).toString('base64');
 }
 fs.writeFileSync('recorded-sensors.json',JSON.stringify({workspace,angles,images}));
 const pilot=workspace.pilots[0],traces=pilot.traces.filter(t=>t.condition==='visual');
 const kit=proofKit(workspace.cases,traces,id=>bytes('pack40/'+id+'/camera.png'));
 const privateFiles=sensorFiles(workspace.cases,angles,bytes);
 const score=scoreProof(workspace.cases,traces);
 fs.writeFileSync('Camera-Challenge.zip',zipStore(kit.files));
 fs.writeFileSync('Sensor-Training.zip',zipStore(privateFiles));
 fs.writeFileSync('Camera-Scorecard.json',JSON.stringify({model:pilot.short_name,condition:'visual',score},null,2));
 console.log(kit.taskCount,privateFiles.length,score);
}
