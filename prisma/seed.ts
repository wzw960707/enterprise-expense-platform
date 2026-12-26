import bcrypt from 'bcryptjs'
import {db,actor,audit,ensure,type Tx} from '../lib/db'
import {baseStep,day,kinds,periods,type Step,type Field,type DocForm,type Kind,type Perm} from '../lib/domain'
import {processAction} from '../lib/documents'

export const demoOrder=['staff','manager','finance','cashier','vp','admin']
const roles:[string,string,Perm[]][]=[
  ['employee','普通员工',['CREATE']],
  ['leader','部门主管',['CREATE','APPROVE','TEAM']],
  ['reviewer','财务初审',['CREATE','APPROVE','REVIEW','REPORT','BUDGET']],
  ['teller','出纳',['CREATE','PAY']],
  ['executive','VP / 高管',['CREATE','APPROVE','REPORT']],
  ['system','系统管理员',['CREATE','ORG','CONFIG','BUDGET','AUDIT','REPORT']]
]
const departments=[
  ['company','星澜科技','HQ','集团总部','vp'],['market','市场部','MKT','市场营销中心','manager'],
  ['product','产品研发部','RND','产品研发中心','vp'],['sales','销售部','SLS','华东销售中心','vp'],
  ['accounts','财务部','FIN','财务共享中心','finance'],['ops','综合管理部','OPS','行政管理中心','admin']
]
const people=[
  ['vp','顾远航','company','executive','P9',null],
  ['manager','陈明远','market','leader','P7','vp'],
  ['staff','林晓雨','market','employee','P5','manager'],
  ['zhou','周凯','market','employee','P5','manager'],['xu','许嘉宁','market','employee','P6','manager'],
  ['sun','孙悦','market','employee','P5','manager'],['li','李浩然','market','employee','P6','manager'],
  ['finance','王思敏','accounts','reviewer','P7','vp'],['cashier','秦可欣','accounts','teller','P5','finance'],
  ['admin','张睿','ops','system','P7','vp'],['zhao','赵晨','sales','employee','P5','vp'],
  ['he','何以安','product','employee','P6','vp']
] as const
const field=(key:string,label:string,type:Field['type']='text',required=true,options:string[]=[]):Field=>({key,label,type,required,options})
const trip=[field('city','目的地'),field('start','出发日期','date'),field('end','返回日期','date')]
const templates:[Kind,string,string,Field[],boolean][]=[
  ['TRIP','出差申请','CC',trip,false],
  ['REQUEST','费用申请','FY',[field('project','项目名称'),field('use','费用用途','select',true,['业务拓展','市场推广','内部运营','其他'])],false],
  ['TRAVEL','差旅报销','CL',trip,true],
  ['DAILY','日常报销','RB',[field('project','归属项目','text',false)],true],
  ['LOAN','借款单','JK',[field('due','预计还款日','date'),field('purpose','借款用途')],false],
  ['CORP','对公付款','DG',[field('payee','收款单位'),field('bank','开户行'),field('account','收款账号'),field('contract','合同编号','text',false)],false],
  ['REPAY','还款单','HK',[field('method','还款方式','select',true,['银行转账','现金','其他']),field('receipt','回单编号')],false],
]
const subjects=[
  ['travel','1000','差旅费',null],['hotel','1001','住宿费','travel'],['transit','1002','城市交通','travel'],
  ['fare','1003','机票火车票','travel'],['meal','1004','出差餐补','travel'],
  ['office','2000','办公费',null],['stationery','2001','办公用品','office'],['service','2002','软件服务','office'],
  ['business','3000','业务费用',null],['dinner','3001','业务招待','business'],['promo','3002','市场推广','business'],
  ['event','3003','会议会展','business'],['other','9000','其他费用',null]
] as const
const step=(name:string,props:Partial<Step>):Step=>({...baseStep,name,...props})
const finance=step('财务合规初审',{rule:'ROLE',value:'reviewer'})
const vp=step('高管审批',{rule:'ROLE',value:'executive',min:1000000})
const exception=step('超预算特批',{rule:'PERSON',value:'vp',over:'yes',max:999999})
const manager=step('部门主管审批',{})
export async function initialize(tx:Tx,hash:string,demo:boolean){
  for(const [id,name,permissions] of roles)await tx.role.create({data:{id,name,permissions}})
  for(const [id,name,code,title] of departments){
    await tx.department.create({data:{id,name,parentId:id==='company'?null:'company'}})
    await tx.costCenter.create({data:{id:'c-'+id,name:title,code,deptId:id}})
  }
  for(const [id,name,deptId,role,grade,managerId] of people){
    if(!demo&&id!=='admin')continue
    await tx.user.create({data:{id,name:demo?name:'管理员',email:!demo?process.env.ADMIN_EMAIL!:id+'@xinglan.cn',
      hash,grade,deptId,centerId:'c-'+deptId,managerId:demo?managerId:null,demo:demo&&demoOrder.includes(id),roles:{connect:{id:role}}}})
  }
  if(demo)for(const [id,,,,ownerId] of departments)await tx.costCenter.update({where:{id:'c-'+id},data:{ownerId}})
  for(const [id,code,name,parentId] of subjects)await tx.subject.create({data:{id,code,name,parentId}})
  for(const [kind,name,pre,fields,requireInvoice] of templates)await tx.template.create({data:{kind,name,pattern:pre+'{YYYYMMDD}-{SEQ}',fields,requireInvoice}})
  await audit(tx,'admin','初始化','系统','组织、角色、科目及七类模板')
  if(!demo)return
  for(const grade of ['P5','P6','P7','P9','*']){
    const weight=grade==='P9'?2:grade==='P7'?1.5:grade==='P6'?1.2:1
    for(const [subjectId,city,cap,hard] of [['hotel','*',450,false],['hotel','上海',600,false],['hotel','北京',600,false],['transit','*',200,false],['meal','*',120,true]] as const)
      await tx.standard.create({data:{subjectId,city,grade,ceiling:Math.round(cap*weight*100),hard}})
  }
  const addFlow=async(id:string,name:string,priority:number,types:readonly Kind[],steps:Step[],cc:string[])=>tx.workflow.create({
    data:{id,name,priority,kinds:[...types],steps,cc}
  })
  await addFlow('special','总部与财务专用审批',1,kinds,[{...finance,dept:'company'},step('高管复核',{dept:'accounts',rule:'PERSON',value:'vp'})],['admin'])
  await addFlow('apply','事前申请审批',10,['TRIP','REQUEST'],[manager,vp,exception],['finance'])
  await addFlow('claim','报销与付款审批',20,['TRAVEL','DAILY','CORP'],[manager,finance,vp,exception],['admin'])
  await addFlow('loan','借还款审批',30,['LOAN','REPAY'],[manager,finance,{...vp,kind:'LOAN'}],['admin'])
  const [year,quarter,month]=periods(day())
  const budget=async(dept:string,period:string,limit:number,hard:boolean,subjectId:string|null=null,center=false)=>{
    const unit=center?'c-'+dept:dept
    const b=await tx.budget.create({data:{id:[unit,period,subjectId||'all'].join('-'),scopeKey:[center?'C':'D',unit,subjectId||'*',period].join(':'),
      deptId:center?null:unit,centerId:center?unit:null,period,limit:limit*100,hard,subjectId}})
    await tx.budgetEntry.create({data:{action:'编制',actorId:'admin',budgetId:b.id,deltaLimit:b.limit,note:'初始预算'}})
  }
  for(const [dept] of departments)await budget(dept,year,dept==='market'?500000:300000,true)
  await budget('market',quarter,220000,false)
  await budget('market',month,125000,false)
  await budget('market',year,72000,false,'travel',true)
  await budget('market',year,90000,true,'office')
  await budget('sales',quarter,180000,false)
}

export async function examples(tx:Tx){
  let invoice=120000
  const now=new Date()
  const today=day(now)
  const shifted=(days:number)=>day(new Date(now.getTime()-86400000*days))
  const users=Object.fromEntries(await Promise.all(people.map(async ([id])=>[id,await actor(tx,id)] as const)))
  async function create(author:string,kind:Kind,title:string,amount:number,subjectId:string,stage:number,age:number,loanId?:string){
    const date=shifted(Math.floor(age/24))
    const issued=new Date(now.getTime()-3600000*age)
    const num=String(++invoice)
    const travel=kind==='TRAVEL'||kind==='TRIP'
    const form:DocForm={kind,title,date,note:title+'，请审核。',fields:{
      city:'上海',start:date,end:date,project:'品牌增长计划',use:'市场推广',due:shifted(-30),purpose:title,
      payee:'上海云杉会展服务有限公司',bank:'招商银行上海分行',account:'62250000'+num,contract:'HT-'+num,
      method:'银行转账',receipt:'RC-'+num},
      lines:[{subjectId,amount:Math.round(amount*100),quantity:subjectId==='hotel'?2:1,city:travel?'上海':'杭州',memo:title}],
      invoices:['TRAVEL','DAILY','CORP'].includes(kind)?[{number:'26'+num,date,amount:Math.round(amount*100),seller:travel?'上海商旅服务有限公司':'云杉企业服务有限公司'}]:[],
      offset:loanId?Math.round(amount*100):0,loanId:loanId||null,priorId:null}
    const result=await processAction(tx,users[author],{form,op:stage<0?'draft':'submit'})
    ensure('id' in result && typeof result.id==='string','初始化失败')
    const id=result.id
    const read=()=>tx.document.findUniqueOrThrow({where:{id}})
    for(let n=0;n<stage;n++){
      const doc=await read()
      if(doc.status==='PAYABLE'&&stage===9){
        await processAction(tx,users.cashier,{op:'pay',id,version:doc.version,reference:'DEMO-'+num})
        break
      }
      if(doc.status!=='SUBMITTED')break
      const task=await tx.task.findFirstOrThrow({where:{documentId:id,status:'PENDING'}})
      await processAction(tx,users[task.userId],{op:'pass',comment:'审核无误，同意',id,version:doc.version})
    }
    const finish=new Date(issued.getTime()+60000*10)
    await tx.document.update({where:{id},data:{createdAt:issued,submittedAt:stage<0?null:issued,updatedAt:finish}})
    await tx.payment.updateMany({where:{documentId:id},data:{createdAt:finish}})
    await tx.task.updateMany({where:{documentId:id},data:{createdAt:issued}})
    await tx.task.updateMany({where:{documentId:id,status:'APPROVED'},data:{actedAt:finish}})
    await tx.budgetEntry.updateMany({where:{documentId:id},data:{createdAt:finish}})
    const logs=await tx.audit.findMany({where:{documentId:id},orderBy:{id:'asc'}})
    for(const [i,l] of logs.entries())await tx.audit.update({where:{id:l.id},data:{createdAt:new Date(issued.getTime()+i*30000)}})
    return id
  }
  const elapsed=Math.floor((Date.parse(today)-Date.parse(today.slice(0,4)+'-01-01'))/86400000)
  for(let i=0;i<12;i++){
    const n=Math.floor(elapsed*(12-i)/13)
    await create(i%2?'xu':'staff','CORP',String(i+1).padStart(2,'0')+' 期品牌推广服务费',[13600,18700,21300,16900,25400,13400,19700,23400,12300,19500,17600,22300][i],'promo',9,n*24+1)
    await create(i%2?'zhou':'sun','TRAVEL','区域渠道走访差旅费 · 第 '+(i+1)+' 期',1650+i*152,'fare',9,n*24+2)
    await create('li','DAILY','市场活动物料采购 · 第 '+(i+1)+' 批',620+i*215,'stationery',9,n*24+3)
  }
  await create('zhao','CORP','渠道合作伙伴年会场租',38600,'event',9,150)
  await create('he','DAILY','原型设计软件订阅',6850,'service',9,124)
  await create('he','TRAVEL','深圳技术交流会',2380,'fare',9,114)
  await create('admin','CORP','办公设备采购尾款',35200,'stationery',9,105)
  await create('manager','DAILY','客户交流会茶歇费',1280,'dinner',9,88)
  await create('manager','TRAVEL','华南市场调研差旅报销',3580.5,'fare',9,74)
  await create('manager','LOAN','年度峰会备用金',5000,'other',9,100)
  const loan=await create('staff','LOAN','展会筹备备用金',8000,'other',9,72)
  await create('staff','REPAY','退回未使用备用金',1200,'other',9,64,loan)
  await create('staff','TRIP','华东大区客户拜访申请',4600,'fare',1,52)
  await create('staff','TRAVEL','杭州出差交通费',1380,'fare',2,48)
  await create('zhou','CORP','品牌设计服务费',23500,'promo',2,40)
  await create('staff','DAILY','客户答谢会餐费',2650,'dinner',1,32)
  await create('manager','REQUEST','新季度品牌投放计划',15000,'promo',0,26)
  await create('manager','DAILY','团队季度复盘餐费',1268,'dinner',1,19)
  await create('manager','TRAVEL','北京渠道会议差旅费',2350,'fare',0,8)
  await create('manager','CORP','新品发布会场地预付款',38000,'event',-1,4)
  await create('staff','DAILY','市场部日常办公耗材',286,'stationery',-1,12)
  await create('zhao','REQUEST','华东渠道推广',24000,'promo',0,21)
  await create('staff','REPAY','归还展会备用金',600,'other',0,22,loan)
  await create('xu','REQUEST','品牌宣传物料制作',6500,'promo',0,21)
  await create('zhou','TRIP','深圳行业交流会出差申请',3200,'fare',0,20)
  await create('sun','LOAN','市场活动备用金借款',5000,'other',0,17)
  await create('li','CORP','品牌发布会场地租赁',18600,'event',0,6)
  await create('xu','DAILY','客户接待餐费报销',1280,'dinner',0,4)
  await create('zhou','TRIP','北京产品发布会出差申请',4500,'fare',0,2)
  await create('staff','TRAVEL','上海客户拜访差旅报销',2860.5,'hotel',0,0.6)
}

async function main(){
  if(await db.user.count()){console.log('数据库已有用户，跳过初始化。');return}
  const demo=process.env.DEMO_MODE==='true'
  ensure(demo||(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD&&process.env.ADMIN_PASSWORD.length>=12),'非演示初始化需要 ADMIN_EMAIL 和至少 12 位 ADMIN_PASSWORD')
  const hash=await bcrypt.hash(demo?'Yunfan@2026':process.env.ADMIN_PASSWORD!,12)
  await db.$transaction(async tx=>{
    await initialize(tx,hash,demo)
    if(demo)await examples(tx)
  },{timeout:120000})
  console.log('初始化完成',await db.user.count(),'名员工',await db.document.count(),'张单据',await db.audit.count(),'条审计记录')
}
if(process.argv[1]?.endsWith('seed.ts'))main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect())
