// Run only in the disposable local project created by verify-intl-path.mjs.
using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using UnityEngine;

public static class IntlPathProbe {
    [Serializable] class Route {
        public string name;
        public string curve;
        public float speed;
        public int mode;
    }

    public static void Run() {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        string work = Directory.GetParent(Application.dataPath).FullName;
        string root = File.ReadAllText(Path.Combine(work, "root.txt"));
        var dll = Assembly.LoadFrom(Path.Combine(root, "Library/ScriptAssemblies/PathCreator.dll"));
        var dataType = dll.GetType("PathCreation.PathCreatorData", true);
        var curveType = dll.GetType("PathCreation.BezierPath", true);
        var endType = dll.GetType("PathCreation.EndOfPathInstruction", true);
        var origin = new GameObject("Path origin");
        var inputs = File.ReadAllLines(Path.Combine(work, "paths.jsonl"));
        int frames = 0;
        try {
            using (var samples = File.CreateText(Path.Combine(work, "samples.csv")))
            using (var vertices = File.CreateText(Path.Combine(work, "vertices.csv"))) {
                for (int index=0; index<inputs.Length; index++) {
                    var route = JsonUtility.FromJson<Route>(inputs[index]);
                    // Same object construction as UnitPathManager.InitializeEditorData.
                    var data = Activator.CreateInstance(dataType);
                    dataType.GetMethod("Initialize").Invoke(data, new object[]{false});
                    var curve = JsonUtility.FromJson(route.curve, curveType);
                    dataType.GetProperty("bezierPath").SetValue(data, curve);
                    var path = dataType.GetMethod("GetVertexPath").Invoke(data, new object[]{origin.transform});
                    var type = path.GetType();
                    var points = (Vector3[])type.GetField("localPoints").GetValue(path);
                    var lengths = (float[])type.GetField("cumulativeLengthAtEachVertex").GetValue(path);
                    if (points.Length < 2 || points.Length != lengths.Length) throw new InvalidDataException(route.name);
                    for (int i=0; i<points.Length; i++) {
                        var p=points[i];
                        vertices.WriteLine($"{index},{i},{lengths[i]:R},{p.x:R},{p.y:R},{p.z:R}");
                    }
                    var position = type.GetMethod("GetPointAtDistance");
                    var mode = Enum.ToObject(endType, route.mode);
                    foreach (int hz in new[]{30,60}) {
                        for (int i=0; i<=12*hz; i++) {
                            float distance = (float)(i/(double)hz*route.speed);
                            var p = (Vector3)position.Invoke(path, new object[]{distance,mode});
                            samples.WriteLine($"{index},{hz},{i},{p.x:R},{p.y:R},{p.z:R}");
                            frames++;
                        }
                    }
                }
            }
            Debug.Log($"INTL PathCreator completed {Application.unityVersion} rows={inputs.Length} frames={frames}");
        } finally {
            UnityEngine.Object.DestroyImmediate(origin);
        }
    }
}
