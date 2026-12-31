// Editor-only isolated probe. BattleCore is read from the local client. No game bootstrap or network.
using System;
using System.Globalization;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using UnityEngine;
using System.Runtime.Remoting.Proxies;
using System.Runtime.Remoting.Messaging;
using System.Linq;
public static class IntlLive {
    static Assembly battle;
    static string root;
    const BindingFlags Flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.FlattenHierarchy;
    static Type Ty(string name) => battle.GetType("FlightShooting.BattleCore."+name,true);
    static object Add(string name) {
        var o=new GameObject(name).AddComponent(Ty(name));

        return o;
    }
    sealed class Owner : RealProxy {
        readonly object context=System.Runtime.Serialization.FormatterServices.GetUninitializedObject(Ty("BattleContext"));
        public Owner():base(Ty("IBattleEntity")){
            var property=context.GetType().GetProperty("runBattleData");
            property.SetValue(context,System.Runtime.Serialization.FormatterServices.GetUninitializedObject(property.PropertyType));
        }
        public override IMessage Invoke(IMessage msg){
            var call=(IMethodCallMessage)msg;
            var type=((MethodInfo)call.MethodBase).ReturnType;
            object ret=type==typeof(void)||!type.IsValueType ? null : Activator.CreateInstance(type);
            if(call.MethodName=="get_battleContext")ret=context;
            if(call.MethodName=="get_isPlayer")ret=true;
            return new ReturnMessage(ret,null,0,call.LogicalCallContext,call);
        }
    }
    static object Invoke(object o,string key, params object[] args) => o.GetType().GetMethods(Flags).Single(m=>m.Name==key && m.GetParameters().Length==args.Length).Invoke(o,args);
    static FieldInfo Field(object o,string key){
        for(Type t=o.GetType(); t!=null;t=t.BaseType){
            var f=t.GetField(key,Flags);
            if(f!=null)return f;
        }
        throw new Exception(key);
    }
    static object Get(object o,string k)=>Field(o,k).GetValue(o);
    static void Set(object o,string k,object v)=>Field(o,k).SetValue(o,v);
    static object Register(string name) {
        object o=Add(name);
        Invoke(o,"Register",0,o);
        return o;
    }
    [Serializable] class Dist {public float m_betweenAngle, m_betweenPos;}
    [Serializable] class Settings {public string m_emitRoot;public int m_bulletNum,m_multiWay,m_wayNum;public float m_bulletSpeed,m_angle,m_pos,m_betweenDelay;public Dist m_distParam;}
    [Serializable] class Queue {public float m_afterDelay; public Settings m_emitParam;}
    [Serializable] class Fixture {public string m_Name;public float m_atkAddition;public int m_loop,m_axisMove,m_inheritAngle;public Queue[] m_emitterQueues;}
    static void Apply(object obj,object cfg){
        foreach(var field in cfg.GetType().GetFields()){
            var key=field.Name;
            if(key=="m_emitterQueues"||key=="m_Name")continue;
            var type=Field(obj,key).FieldType;
            object val=field.GetValue(cfg);
            if(type.IsEnum)val=Enum.ToObject(type,val);
            else if(type==typeof(bool))val=Convert.ToBoolean(val);
            else if(val is Dist){Apply(Get(obj,key),val);continue;}
            Set(obj,key,val);
        }
    }
    // Neutral actor and explicit timing inputs. All emitters and bullet behaviours
    // are the original compiled classes. Prefab visuals / hit callbacks are detached.
    [Serializable] class Batch { public int count;public float start, interval, speed, reentry; public string curve; }
    [Serializable] class Wave { public int group; public int hp,def; public Batch[] batches; }
    sealed class Enemy {
        public BoxCollider box;
        public int hp;
        public double at, travel;
        public Batch batch;
        public object path;
        public Func<float,Vector3> sample;
    }
    static List<Enemy> CreateWave(Wave wave){
        var all=new List<Enemy>();
        var dll=Assembly.LoadFrom(Path.Combine(root,"Library/ScriptAssemblies/PathCreator.dll"));
        var creator=dll.GetType("PathCreation.PathCreatorData",true);
        var stop=Enum.Parse(dll.GetType("PathCreation.EndOfPathInstruction",true),"Stop");
        foreach(var batch in wave.batches){
            var data=Activator.CreateInstance(creator);
            Invoke(data,"Initialize",false);
            creator.GetProperty("bezierPath").SetValue(data,JsonUtility.FromJson(batch.curve,dll.GetType("PathCreation.BezierPath",true)));
            var path=Invoke(data,"GetVertexPath",new GameObject("origin").transform);
            float length=(float)Get(path,"length");
            for(int i=0;i<batch.count;i++){
                var b=new GameObject("base_small").AddComponent<BoxCollider>();
                b.gameObject.layer=9;
                all.Add(new Enemy{box=b,hp=wave.hp,batch=batch,at=batch.start+i*batch.interval,
                    travel=length/batch.speed,path=path,sample=d=>(Vector3)Invoke(path,"GetPointAtDistance",d,stop)});
            }
        }
        return all;
    }
    static void Simulate(string input, int hz, StreamWriter trace, Wave wave=null) {
        var timer=Register("GameTimer");
        var updater=Register("BulletUpdater");
        var shots=Register("EmittingUpdater");
        var pool=Register("BulletPool");
        var cam=new GameObject("top").AddComponent<Camera>();
        cam.transform.SetPositionAndRotation(new Vector3(0,10,5),Quaternion.Euler(90,0,0));
        cam.orthographic=true;
        cam.orthographicSize=6;
        Set(updater,"m_bulletCamera",cam);
        Invoke(updater,"Awake");
        var es=(Component)Add("EmittingSystem");
        es.transform.position=new Vector3(0,0,1);
        var p=ScriptableObject.CreateInstance(Ty("EmittingSystemPreset"));
        var prefab=new GameObject("projectile");
        var map=(IDictionary)Get(pool,"m_pooledBulletDic");
        object group=Activator.CreateInstance(map.GetType().GetGenericArguments()[1]);
        map.Add(prefab.GetInstanceID(),group);
        IList list=(IList)Get(group,"m_bulletList");
        for(int i=0;i<96;i++){
            object b=Add("BattleBullet");
            Invoke(b,"Awake");
            list.Add(b);
        }
        var cfg=JsonUtility.FromJson<Fixture>(input);
        p.name=cfg.m_Name;
        Apply(p,cfg);
        var queues=(IList)Activator.CreateInstance(Field(p,"m_emitterQueues").FieldType);
        var queue=Activator.CreateInstance(Ty("EmitterParams+EmitterQueue"));
        var param=Activator.CreateInstance(Ty("EmitterParams+Param"));
        foreach(var f in param.GetType().GetFields())if(f.FieldType.DeclaringType==Ty("EmitterParams")&&f.FieldType.IsClass) f.SetValue(param,Activator.CreateInstance(f.FieldType));
        Apply(param,cfg.m_emitterQueues[0].m_emitParam);
        Set(param,"m_bulletPrefab",prefab);
        Set(queue,"m_emitParam",param);
        Set(queue,"m_afterDelay",cfg.m_emitterQueues[0].m_afterDelay);
        queues.Add(queue);
        Set(p,"m_emitterQueues",queues);
        Set(p,"m_fireEffect",Activator.CreateInstance(Field(p,"m_fireEffect").FieldType));
        var damage=Ty("DamageCalculator").GetMethod("InternalDamage",Flags);
        float scale=(float)Get(p,"m_atkAddition");
        var fleet=wave==null?null:CreateWave(wave);
        int hitDamage=Mathf.FloorToInt((float)damage.Invoke(null,new object[]{(wave==null?100f:300f)*scale,wave==null?15f:(float)wave.def,1f}));
        var target=new GameObject("1201").AddComponent<BoxCollider>();
        target.gameObject.layer=9;
        target.enabled=wave==null;
        target.size=new Vector3(.3905692896f,1,.3626714832f);
        target.transform.position=new Vector3(0,0,5.43f);
        Physics.SyncTransforms();
        Set(es,"m_preset",p);
        Invoke(es,"Init",new Owner().GetTransparentProxy(),null);
        Invoke(es,"StartShotRoutine",0f);
        float dt=1f/hz;
        Set(timer,"m_deltaTime",dt);
        Set(timer,"m_deltaFrameCount",60f/hz);
        IList active=(IList)Get(updater,"m_bulletList");
        var extent=new Vector3(.055f,.055f,.055f);
        int hp=1000000;
        var remove=Ty("BattleBullet").GetMethod("RemoveThisImmediate",Flags);
        object reason=Activator.CreateInstance(remove.GetParameters()[0].ParameterType);
        var previous=new Dictionary<Component,Vector3>();
        for(int i=0;i<(wave==null?12:30)*hz;i++){
            if(wave!=null){
                foreach(var e in fleet){
                    double age=i/(double)hz-e.at;
                    double phase=age%(e.travel+e.batch.reentry);
                    e.box.enabled=e.hp>0 && age>=0 && phase<e.travel;
                    if(!e.box.enabled)continue;
                    Vector3 pos=e.sample((float)(phase*e.batch.speed));
                    float k=8.85f/(8.85f-pos.y);
                    e.box.transform.position=new Vector3(pos.x*k,0,pos.z*k);
                    e.box.size=target.size*k;
                    if(Mathf.Abs(pos.x*k)>=4||pos.z*k<0||pos.z*k>=10)e.box.enabled=false;
                }
                Physics.SyncTransforms();
            }
            Set(timer,"m_totalFrameCount",(i+1)*60f/hz);
            previous.Clear();
            foreach(Component b in active)previous.Add(b,b.transform.position);
            Invoke(updater,"UpdateBullets",dt);
            int hits=0;
            for(int j=active.Count-1;j>=0;j--){
                Component b=(Component)active[j];
                var from=previous[b];
                var diff=b.transform.position-from;
                if(wave!=null){
                    var overlap=Physics.OverlapBox(from,extent,Quaternion.identity,1<<9).FirstOrDefault();
                    RaycastHit contact;
                    if(!overlap&&Physics.BoxCast(from,extent,diff.normalized,out contact,Quaternion.identity,diff.magnitude,1<<9))overlap=contact.collider;
                    if(overlap){
                        var e=fleet.Single(t=>t.box==overlap);
                        e.hp=Math.Max(0,e.hp-hitDamage);
                        if(e.hp==0)e.box.enabled=false;
                        hits++;
                        remove.Invoke(b,new object[]{reason});
                    }
                } else if(Physics.CheckBox(from,extent,Quaternion.identity,1<<9) ||
                   Physics.BoxCast(from,extent,diff.normalized,Quaternion.identity,diff.magnitude,1<<9)){
                    int count=(int)Get(b,"equalTo");
                    hp-=hitDamage*count;
                    hits+=count;
                    remove.Invoke(b,new object[]{reason});
                }
            }
            int old=active.Count;
            es.transform.position=new Vector3(wave==null?((i*17/hz)%9-4)*.043f:0f,0,1);
            Invoke(shots,"UpdateShots",dt);
            Physics.Simulate(dt);
            if(wave!=null){
                trace.Write(wave.group+","+hz+","+i+","+(active.Count-old)+","+hits);
                foreach(var e in fleet)trace.Write(","+e.hp);
                trace.WriteLine();
                if(fleet.All(e=>e.hp==0))break;
                continue;
            }
            trace.Write(p.name+","+hz+","+i+","+(active.Count-old)+","+hits+","+hp);
            foreach(Component b in active) {
                var v=b.transform.position;
                trace.Write(","+v.x.ToString("R")+","+v.z.ToString("R")+","+Get(b,"equalTo"));
            }
            trace.WriteLine();
        }
        if(wave!=null)foreach(var e in fleet)UnityEngine.Object.DestroyImmediate(e.box.gameObject);
        UnityEngine.Object.DestroyImmediate(target.gameObject);
    }
    sealed class Magnet : RealProxy {
        public Vector3 position;
        public float range;
        public Magnet():base(typeof(FlightShooting.BattleCore.IPhysicsItemMoveContext)){}
        public override IMessage Invoke(IMessage msg){
            var call=(IMethodCallMessage)msg;
            object ret=null;
            switch(call.MethodName){
                case "set_position": position=(Vector3)call.Args[0]; break;
                case "get_position": ret=position; break;
                case "get_collectAnchor": ret=new Vector3(0,0,1); break;
                case "get_collectRange": ret=range; break;
                case "get_canSuction": ret=true; break;
                default: throw new Exception(call.MethodName);
            }
            return new ReturnMessage(ret,null,0,call.LogicalCallContext,call);
        }
    }
    static void Pickups(StreamWriter trace) {
        for(int j=0;j<36;j++){
            var ctx=new Magnet{position=new Vector3(.9f,0,2+j%6),range=3.6f+1.5f*(j/12)};
            var m=new FlightShooting.BattleCore.PhysicsItemMovement();
            Invoke(m,"Setup",ctx.GetTransparentProxy(),new Vector3(-1.2f,0,1.6f),3f,3.4f*1.15f,1f+j%3,null,.4f,.35f);
            for(int i=0;i<180;i++) {
                if(i==105 && j%2==1) {Invoke(m,"CollectFast");ctx.range=99999;}
                Invoke(m,"Update",1f/30);
                trace.WriteLine(j+","+i+","+ctx.position.x.ToString("R")+","+ctx.position.z.ToString("R"));
            }
        }
    }
    public static void Run() {
        root=File.ReadAllText("root.txt").Trim();
        AppDomain.CurrentDomain.AssemblyResolve+=(sender,a)=>{
            string file=new AssemblyName(a.Name).Name+".dll";
            foreach(var dir in new[]{"Library/ScriptAssemblies","Assets/ThirdPart/DoTween","Assets/ThirdPart/AppMatrix/bin","Assets/Plugins/Sirenix/Assemblies","Assets/OPS/Obfuscator.Pro/Plugins"}) {
                string path=Path.Combine(root,dir,file);
                if(File.Exists(path))return Assembly.LoadFrom(path);
            }
            return null;
        };
        battle=Assembly.LoadFrom(Path.Combine(root,"Library/ScriptAssemblies/FlightShooting.BattleCore.dll"));
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        Physics.simulationMode=SimulationMode.Script;
        try {
            string first=File.ReadLines("presets.jsonl").Single(l=>l.Contains("\"PlayerMain_1\""));
            using(var trace=new StreamWriter("wave1001.csv"))
                foreach(var line in File.ReadLines("wave1001.jsonl"))
                    foreach(var hz in new[]{30,60})Simulate(first,hz,trace,JsonUtility.FromJson<Wave>(line));
            using(var trace=new StreamWriter("shots.csv")) {
                foreach(var line in File.ReadLines("presets.jsonl"))foreach(var hz in new[]{30,60})Simulate(line,hz,trace);
            }
            using(var trace=new StreamWriter("items.csv"))Pickups(trace);
            Debug.Log("INTLTR completed "+Application.unityVersion);
        } catch(Exception e){ Debug.LogError("INTLTR "+e.GetBaseException());throw; }
    }
}
