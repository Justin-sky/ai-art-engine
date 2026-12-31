// Editor-only Play Mode. The inactive controller does not start SDKs, network or rendering.
#if UNITY_EDITOR
using System;
using System.Globalization;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using UnityEngine;
using UnityEditor;
using System.Linq;
[InitializeOnLoad]
public sealed class IntlSession : MonoBehaviour {
    const string Pending = "IntlSession.pending";
    const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
    static IntlSession() { EditorApplication.playModeStateChanged+=Transition; }
    public static void Run() {
        SessionState.SetBool(Pending,true);
        EditorApplication.isPlaying=true;
    }
    static void Transition(PlayModeStateChange state) {
        if(state!=PlayModeStateChange.EnteredPlayMode||!SessionState.GetBool(Pending,false))return;
        SessionState.EraseBool(Pending);
        try {
            var actor=new GameObject("INTL").AddComponent<IntlSession>();
            actor.Begin();
        } catch(Exception e){Stop(e);}
    }
    static void Stop(Exception e) {
        Debug.LogError("INTL session failed "+e.GetBaseException()+"\n"+e);
        EditorApplication.Exit(3);
    }
    static object Get(object obj,string key)=>obj.GetType().GetProperty(key,All).GetValue(obj);
    static void Put(object obj,string key,object value)=>obj.GetType().GetProperty(key,All).SetValue(obj,value);
    static object Call(object obj,string key,params object[] args)=>obj.GetType().GetMethod(key,All).Invoke(obj,args);
    static void Set(object obj,string key,object val) {
        var f=obj.GetType().GetField(key,All);
        f.SetValue(obj,f.FieldType.IsEnum?Enum.ToObject(f.FieldType,val):val);
    }
    Assembly battle;
    Type Ty(string name)=>battle.GetType("FlightShooting.BattleCore."+name,true);
    object controller,data,factory;
    void Begin() {
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        Time.captureDeltaTime=1f/30;
        var root=File.ReadAllText("root.txt").Trim();
        AppDomain.CurrentDomain.AssemblyResolve+=(sender,a)=>{
            string file=new AssemblyName(a.Name).Name+".dll";
            foreach(var dir in new[]{"Library/ScriptAssemblies","Assets/ThirdPart/DoTween","Assets/ThirdPart/AppMatrix/bin","Assets/Plugins/Sirenix/Assemblies","Assets/OPS/Obfuscator.Pro/Plugins"}) {
                string path=Path.Combine(root,dir,file);
                if(File.Exists(path))return Assembly.LoadFrom(path);
            }
            return null;
        };
        battle=Assembly.LoadFrom(Path.Combine(root,"Library/ScriptAssemblies/FlightShooting.BattleCore.dll"));
        var parser=Ty("BattleCommandArgsGenerator").GetMethods(All).Single(m=>m.Name=="ToBattleCommandArgs"&&m.GetParameters()[0].ParameterType.Name=="Behaviour");
        using(var report=new StreamWriter("commands.csv")){
            foreach(int code in new[]{50,52,53}) {
                var args=parser.GetParameters().Select(p=>p.ParameterType.IsValueType?Activator.CreateInstance(p.ParameterType):null).ToArray();
                args[0]=Activator.CreateInstance(parser.GetParameters()[0].ParameterType);
                Set(args[0],"cmdType",code);
                var result=parser.Invoke(null,args);
                report.WriteLine(code+","+(result==null?"null":result.GetType().Name));
            }
        }
        var go=new GameObject("Controller");
        go.SetActive(false);
        controller=go.AddComponent(Ty("StageController"));
        data=Get(controller,"battleData");
        factory=Activator.CreateInstance(Ty("BatchFactory"));
        Set(controller,"batchFactory",factory);
        var waves=(IList)Get(data,"currWaves");
        foreach(var line in File.ReadLines("waves.csv")){
            var w=line.Split(',');
            var conf=Activator.CreateInstance(waves.GetType().GetGenericArguments()[0]);
            Set(conf,"id",int.Parse(w[0]));
            Set(conf,"waveType",int.Parse(w[1]));
            Set(conf,"finishWay",int.Parse(w[2]));
            Set(conf,"finishDelay",float.Parse(w[3]));
            Set(conf,"duration",float.Parse(w[4]));
            Put(conf,"dTimeLimit",float.Parse(w[5]));
            waves.Add(conf);
        }
        Put(data,"waveTotals",waves.Count);
        Put(data,"currWaveIndex",0);
        Put(data,"currWaveIndexOfSegment",0);

        var body=new GameObject("hull");
        body.layer=8;
        var hull=Array.ConvertAll(File.ReadAllText("hull.csv").Split(','),float.Parse);
        var cap=body.AddComponent<CapsuleCollider>();
        cap.direction=2;cap.radius=hull[0];cap.height=2*(hull[0]+hull[1]);
        cap.center=new Vector3(0,0,hull[2]);
        var box=body.AddComponent<BoxCollider>();
        box.size=new Vector3(2*hull[3],1,2*hull[4]);box.center=new Vector3(0,0,hull[5]);
        var target=new GameObject("target");
        target.layer=9;
        targetBox=target.AddComponent<BoxCollider>();
        Physics.SyncTransforms();
        var calc=Ty("DamageCalculator");
        damage=calc.GetMethod("InternalDamage",All);
        elements=calc.GetMethod("CalculateElementDamageRatio",All);
        cards=calc.GetMethod("CalcDamageBySkillCardsCount",All);
        drone=Enum.Parse(cards.GetParameters()[1].ParameterType,"Drone");
        normal=Enum.ToObject(drone.GetType(),0);
        frames=File.ReadLines("queries.csv").GetEnumerator();
        output=new StreamWriter("answers.csv");
        frames.MoveNext();
        ready=true;
    }
    MethodInfo damage,elements,cards;
    object drone,normal;
    BoxCollider targetBox;
    IEnumerator<string> frames;
    StreamWriter output;
    readonly Dictionary<int,long[]> targets=new Dictionary<int,long[]>();
    bool ready;
    int index,previous=-1,waiting;
    long total;
    // Recompute raw and effective damage. HP and shield are only seeded on first contact.
    string Hit(string[] p){
        int key=int.Parse(p[1]);
        if(!targets.TryGetValue(key,out var target)) {
            target=new long[]{long.Parse(p[2]),long.Parse(p[3])};
            targets.Add(key,target);
        }
        float V(int i)=>float.Parse(p[i]);
        float dm=V(5)*V(6);
        float atk=(V(4)*dm+V(7))*(1+V(8))*(1+V(9));
        float element=(float)elements.Invoke(null,new object[]{V(10),V(11)});
        float d=(float)damage.Invoke(null,new object[]{atk,V(12),element});
        if(V(13)>0)d*=Mathf.Max(1,V(14));
        float bonus=V(15);
        if (V(25)!=0) bonus+=V(25)*(1/dm-1/V(26))*(1+V(27))*(1+V(28));
        d*=bonus;
        d*=V(16);
        float skill=V(20)==0?1:(float)cards.Invoke(null,new object[]{int.Parse(p[19]),V(20)==2?drone:normal});
        d*=V(17)*(1+Mathf.Max(0,V(18)))*skill*V(21)*(1-V(22));
        d*=V(23);
        d*=V(24);
        if(float.IsNaN(d)||float.IsInfinity(d))throw new Exception("Invalid damage");
        long raw=(long)Math.Max(0,d),absorbed=Math.Min(target[1],raw),dealt=Math.Min(target[0],raw-absorbed);
        target[0]-=dealt;
        target[1]-=absorbed;
        total+=dealt;
        return raw+":"+dealt;
    }
    bool Cast(string[] p) {
        var x=float.Parse(p[1]);var z=float.Parse(p[2]);
        var from=new Vector3(x,0,z);
        var delta=new Vector3(float.Parse(p[3]),0,float.Parse(p[4]));
        float r=float.Parse(p[5]);
        if(p[0]=="I"){
            return Physics.CheckSphere(from,r,1<<8)||
              (delta.sqrMagnitude>0&&Physics.SphereCast(from,r,delta.normalized,out _,delta.magnitude,1<<8));
        }
        var size=new Vector3(2*float.Parse(p[6]),1,2*float.Parse(p[7]));
        if(targetBox.size!=size) {targetBox.size=size; Physics.SyncTransforms();}
        var ext=new Vector3(r,0.05f,r);
        return Physics.CheckBox(from,ext,Quaternion.identity,1<<9)||
          (delta.sqrMagnitude>0&&Physics.BoxCast(from,ext,delta.normalized,Quaternion.identity,delta.magnitude,1<<9));
    }
    int WaveID()=> (int) Get(data,"currWaveConf").GetType().GetField("id").GetValue(Get(data,"currWaveConf"));
    bool Done()=>(bool)Call(controller,"IsWaveFinished");
    bool ended;
    void Update() {
        if(!ready)return;
        try{
            if(Math.Abs(Time.deltaTime-1f/30)>1e-6){
                if(index!=0||++waiting>60)throw new Exception("unexpected deltaTime "+Time.deltaTime);
                return;
            }
            if(previous!=-1&&Time.frameCount!=previous+1)throw new Exception("skipped frame");
            previous=Time.frameCount;
            var probes=new System.Text.StringBuilder();
            var hits=new List<string>();
            while(true){
                var p=frames.Current.Split(',');
                switch(p[0]){
                    case "O":case "I":probes.Append(Cast(p)?'1':'0');break;
                    case "D":hits.Add(Hit(p));break;
                    case "F":{
                        Call(data,"UpdateTime",Time.deltaTime);
                        Put(data,"waveElapsedTime",(float)Get(data,"waveElapsedTime")+Time.deltaTime);
                        // Spawn and unit-lifecycle observations drive the batch predicate.
                        // Finish delay, current wave, and final-wave flags are evaluated by the DLL.
                        Set(factory,"unitCount",int.Parse(p[1]));
                        Set(factory,"finishedUnitCount",int.Parse(p[2]));
                        ended=Done();
                        output.WriteLine("F,"+index+","+WaveID()+","+Time.frameCount+","+(ended?1:0)+","+total+","+probes+","+string.Join("|",hits));
                        index++;
                        if(!frames.MoveNext())throw new Exception("missing end");
                        return;
                    }
                    case "Z":{
                        var conf=Get(data,"currWaveConf");
                        bool cabin=(int)conf.GetType().GetField("waveType").GetValue(conf)==3;
                        bool last=(bool)Call(data,"IsLastWave");
                        if(!cabin&&!ended){
                            if(++waiting>300)throw new Exception("client never completed wave "+WaveID());
                            ended=Done();
                            if(!ended)return;
                        }
                        Call(data,"OnWaveCleared");
                        output.WriteLine("Z,"+Get(data,"clearedWaveIndex")+","+WaveID()+","+(last?1:0)+","+waiting+","+total);
                        total=0;
                        waiting=0;
                        ended=false;
                        if(last){
                            if(frames.MoveNext())throw new Exception("extra inputs");
                            frames.Dispose();
                            output.Close();
                            Debug.Log("INTL session completed "+Application.unityVersion+" "+index);
                            ready=false;
                            EditorApplication.Exit(0);return;
                        }
                        Call(data,"NextWave");
                        Put(data,"waveElapsedTime",0f);
                        break;
                    }
                    default:throw new Exception("unknown input");
                }
                if(!frames.MoveNext())throw new Exception("incomplete session");
            }
        } catch(Exception e){ready=false;output?.Dispose();Stop(e);}
    }
}
#endif
