// Run by Unity in an isolated, empty project. Only the trigger dimensions cross
// the project boundary, no game assemblies or assets are loaded.
using UnityEngine;
using System.IO;
using System.Globalization;
public static class IntlProbe {
 public static void Run(){
  var go = new GameObject("INTL");
  var cap = go.AddComponent<CapsuleCollider>();
  var box = go.AddComponent<BoxCollider>();
  cap.isTrigger = box.isTrigger = true;
  cap.direction=2;
  using(var result=new StreamWriter("contacts.txt")){
   foreach(var line in File.ReadAllLines("hulls.txt")){
    var a=System.Array.ConvertAll(line.Split(','),s=>float.Parse(s,CultureInfo.InvariantCulture));
    cap.radius=a[0];cap.height=2*(a[0]+a[1]);cap.center=new Vector3(0,0,a[2]);
    box.size=new Vector3(2*a[3],1,2*a[4]);box.center=new Vector3(0,0,a[5]);
    Physics.SyncTransforms();
    for(int n=0;n<2000;n++){
     float x=((n*139)%997-498)*.0011f,z=((n*83)%701-350)*.0013f;
     float r=(n%3+1)*.017f;
     result.Write(Physics.CheckSphere(new Vector3(x,0,z),r,1,QueryTriggerInteraction.Collide)?"1":"0");
    }
    result.WriteLine();
   }
  }
  Object.DestroyImmediate(go);
 }
}
