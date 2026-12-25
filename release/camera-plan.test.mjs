import assert from "node:assert/strict";
import test from "node:test";
import handler from "../api/camera-plan.js";

const plan = {task:"hidden",count:100,views:3,tier:5,model:"gemini-3-flash-preview",
  settings:{seed:0,cover:"A",shape:"box",terrain:"steps",roomAzimuth:-180,extraElevation:90,ranges:{heightB:[50,320]}}};

async function call(body, method="POST", ip="local") {
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(data) { return {code:this.code,data}; }
  };
  const reply = await handler({body,method,headers:{"x-forwarded-for":ip}},res);
  assert.doesNotMatch(JSON.stringify(reply),/PRIVATE/);
  return reply;
}

test("camera planner validates both sides of the model call", async t => {
  const saved = process.env.ANTHROPIC_API_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  });
  let output = plan;
  const send = t.mock.method(globalThis,"fetch",async (url,options) => {
    assert.equal(url,"https://api.anthropic.com/v1/messages");
    assert.equal(options.headers["x-api-key"],"PRIVATE");
    const request = JSON.parse(options.body);
    assert.equal(request.model,"claude-haiku-5-5");
    assert.doesNotMatch(options.body,/PRIVATE/);
    if (output === null) throw Error("PRIVATE");
    return {ok:true,json:async () => ({content:[{type:"text",text:JSON.stringify(output)}]})};
  });
  const brief={goal:"Identify the highest ball",task:"height",count:100,models:[plan.model]}
  delete process.env.ANTHROPIC_API_KEY;
  assert.deepEqual((await call(null,"GET")).data,{ready:false});
  assert.equal((await call({text:"height",brief})).code,503);
  process.env.ANTHROPIC_API_KEY = "PRIVATE";
  assert.deepEqual((await call(null,"GET")).data,{ready:true});
  assert.equal((await call(null,"PUT")).code,405);
  for (const body of ["{", {}, {text:" "},{text:"x".repeat(601)}, {text:"test",previous:{...plan,views:0}},
    {text:"test",previous:{...plan,settings:{ranges:{heightA:[320,50]}}}}, {text:"test",prompt:"PRIVATE"}])
    assert.equal((await call(body)).code,400);
  for (const text of ["use 4 cameras","five balls","5 balls","101 triplets","zero views","3 pillars"])
    assert.equal((await call({text})).code,422);
  assert.equal((await call({text:"use 3 cams"})).data.unsupported,"objective");
  assert.equal((await call({text:"challenge it under light"})).data.unsupported,"objective");
  assert.equal(send.mock.callCount(),0);
  const body = {text:"hide A with three cameras",previous:plan};
  assert.deepEqual(await call(JSON.stringify(body)),{code:200,data:{plan}});
  assert.deepEqual(JSON.parse(JSON.parse(send.mock.calls[0].arguments[1].body).messages[0].content),body);
  const objective = text => call({text,brief:{...brief,goal:text,task:output.task||"height"}},"POST","objective");
  output = {unsupported:"objective"};
  assert.equal((await call({text:"make it harder"})).data.unsupported,"objective");
  const screenshot="i want 3 balls on 3 pillars with 2 cameras and variying eights"
  assert.equal((await call({text:screenshot})).data.unsupported,"objective")
  assert.equal((await call({text:screenshot,brief:{...brief,count:null}})).data.unsupported,"count")
  assert.equal((await call({text:screenshot,brief:{...brief,models:[]}})).data.unsupported,"models")
  assert.equal((await call({text:screenshot,brief:{...brief,goal:"Compare heights and compare widths"}})).code,422)
  assert.equal((await call({text:"3 balls on 2 pillars",brief})).code,422)
  output={...plan,task:"height",count:1,settings:{objectCount:3,heightC:175,colorC:"yellow"}}
  const first=(await call({text:screenshot,brief},"POST","three")).data.plan
  assert.equal(first.count,100)
  assert.equal(first.views,2)
  assert.equal(first.settings.objectCount,3)
  assert.ok(first.settings.ranges.heightB)
  output={...output,settings:{objectCount:3,colorC:"teal"}}
  assert.equal((await call({text:screenshot,brief},"POST","three")).code,422)
  output = {...plan,task:"height",settings:{relight:45},metric:"preserve",threshold:90};
  assert.deepEqual((await objective("Can it still tell which ball is higher under dimmer light with at least 90% reliability?")).data.plan,output);
  assert.equal((await objective("Compare heights")).data.plan.threshold,undefined);
  const prior = output;
  output = {...plan,task:"height",settings:{},views:2};
  assert.deepEqual((await call({text:"use 2 cams",previous:prior},"POST","objective")).data.plan,{...prior,views:2});
  output = {...plan,metric:"abstain"};
  assert.deepEqual((await objective("Can it abstain on hidden balls?")).data.plan,output);
  for (const patch of [{metric:"PRIVATE"},{threshold:null},{threshold:"90"},{threshold:-1},{threshold:101},
    {task:"height",settings:{},metric:"abstain"}]) {
    output = {...plan,...patch};
    assert.equal((await objective("Hide B with 90% reliability")).code,422);
    assert.equal((await call({text:"edit",previous:output})).code,400);
  }
  for (const [metric,threshold] of [["accuracy",0],["revise",99.5],["complete",100]]) {
    output = {...plan,metric,threshold};
    assert.equal((await objective("Hide B with "+threshold+"% reliability")).code,200);
  }
  output = {...plan,task:"width",settings:{widthA:120,widthB:75,ranges:{widthA:[110,130]}}};
  assert.deepEqual(await call({text:"/width change terrain to ridge",previous:output}),{code:200,data:{plan:output}});
  output = {...plan,task:"height",settings:{width:100,terrain:"ridge"}};
  assert.deepEqual(await call({text:"Compare heights",previous:output}),{code:200,data:{plan:output}});
  for (const patch of [{count:101},{tier:1.5},{views:"2"},{task:"PRIVATE"},{model:"PRIVATE"},
    {extra:"PRIVATE"},{settings:{colorB:"orange"}},{settings:{seed:2**32}},{settings:{terrain:"PRIVATE"}},
    {settings:{ranges:{heightA:[50,321]}}},{settings:{shape:"PRIVATE"}},
    {settings:JSON.parse('{"__proto__":{"x":"PRIVATE"}}')}]) {
    output = {...plan,...patch};
    assert.equal((await call(body)).code,422);
  }
  output = {unsupported:"objects"};
  assert.match((await call(body)).data.error,/two balls/i);
  output = null;
  assert.equal((await call(body)).code,502);
  output = plan;
  for (let i=0;i<20;i++) assert.equal((await call(body,"POST","quota")).code,200);
  assert.equal((await call(body,"POST","quota")).code,429);
});
