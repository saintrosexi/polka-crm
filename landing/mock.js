// только для просмотра: сервер в памяти, выдуманные клиенты
(()=>{
const now=Date.now(), iso=(m)=>new Date(now-m*60000).toISOString();
const cats=[{id:1,name:'Важное',description:'Срочно: всё встало, клиент теряет деньги или очень недоволен',color:'red'},{id:2,name:'Сервер',description:'Сайт или сервис не открывается, упал сервер, ошибки при работе',color:'blue'},{id:3,name:'Интернет',description:'Плохая связь: медленно, обрывы, не работает Wi-Fi или сеть',color:'teal'},{id:4,name:'Вопросы',description:'Цены, услуги, сроки, как что-то сделать. Ничего не сломано',color:'amber'}];
const P=[['Айдар','Сейтов','primer_aidar','501001'],['Марина','','primer_marina','501002'],['Олег','Ким',null,'501003'],['Дана','Әлиева','primer_dana','501004'],['Тимур','Ахметов','primer_timur','501005']];
const T=[[1,3,'Касса не пробивает чеки, очередь стоит!',2],[2,0,'С утра на сайте ошибка 500, клиенты не могут оформить заказ',9],[3,1,'Интернет в офисе еле грузит, видеозвонки рвутся',14],[4,2,'Сколько стоит подключить ещё пять рабочих мест?',26],[null,4,'Добрый день, это снова я',31],[2,4,'Не можем зайти в 1С, пишет «сервер недоступен»',48],[3,3,'Wi-Fi в переговорке отваливается каждые пять минут',63],[1,0,'Срочно, всё упало перед сдачей отчёта',75],[4,1,'Когда сможете приехать настроить принтер?',130]];
let n=30; let reqs=T.map(([c,p,b,m])=>mk(c,p,b,m,'ai'));
function mk(c,p,b,m,s){const[f,l,u,t]=P[p];return{id:n--,tg_id:t,first_name:f,last_name:l,username:u,language_code:'ru',body:b,category_id:c,sorted_by:s,status:'open',created_at:iso(m),updated_at:iso(m),from_client:2-(p>2?1:0)};}
let top=30,last=5; window.mockPush=(b)=>{const r=mk(null,2,b,0,null);r.id=++top;r.created_at=r.updated_at=new Date().toISOString();reqs.unshift(r);setTimeout(()=>{r.category_id=2;r.sorted_by='ai';},4000);};
const real=window.fetch;
window.fetch=async(path,o={})=>{ if(!String(path).startsWith('/api/'))return real(path,o);
 const u=new URL(path,location),b=o.body?JSON.parse(o.body):{},J=(d,s=200)=>new Response(JSON.stringify(d),{status:s}); let m;
 if(u.pathname==='/api/board'){if(sessionStorage.out)return J({error:'Нужно войти'},401);const st=u.searchParams.get('status')||'open';return J({categories:cats,requests:reqs.filter(r=>r.status===st),counts:{open:reqs.filter(r=>r.status==='open').length,done:reqs.filter(r=>r.status==='done').length},bot:{alive:true,seen:true,poll_error:null,ai_error:sessionStorage.err||null}});}
 if(u.pathname==='/api/logout'){sessionStorage.out=1;return J({});} if(u.pathname==='/api/login'){delete sessionStorage.out;return J({});}
 if(u.pathname==='/api/resort'){let c=0;for(const r of reqs)if(r.status==='open'&&!r.category_id){r.sorted_by=null;r.updated_at=new Date().toISOString();c++;setTimeout(()=>{r.sorted_by='ai'},5000);}return J({count:c});}
 if((m=/requests\/(\d+)/.exec(u.pathname))){const r=reqs.find(x=>x.id==m[1]);if('category_id'in b){r.category_id=b.category_id;r.sorted_by='manual';}if(b.status)r.status=b.status;return J({});}
 if((m=/categories\/(\d+)/.exec(u.pathname))){const i=cats.findIndex(x=>x.id==m[1]);if(o.method==='DELETE'){reqs.forEach(r=>{if(r.category_id==m[1])r.category_id=null});cats.splice(i,1);}else Object.assign(cats[i],b);return J({});}
 if(u.pathname==='/api/categories'){if(cats.some(c=>c.name.toLowerCase()===b.name.toLowerCase()))return J({error:'Категория с таким названием уже есть'},409);cats.push({id:++last,...b});return J({},201);}
 return J({},404);};
})();
