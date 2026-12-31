// Isolated numeric fixtures for the reviewed functions loaded by intl-oracle.mjs.
// No Unity assemblies, effects, sounds, user accounts, network or game startup.
// Sets return already-resolved values from the input columns. No attempt is
// made to check buff collection or Unity's random stream with these fixtures.
using System;
using System.Globalization;
using System.Collections.Generic;
using static Fixture;

public static class Mathf {
    public static float Min(float a, float b) => MathF.Min(a, b);
    public static float Max(float a, float b) => MathF.Max(a, b);
    public static float Abs(float a) => MathF.Abs(a);
    public static float Sign(float x) => x < 0 ? -1 : 1;
}
public static class Random {
    public static float Range(float a, float b) => F("rollCrit");
}
public static class RandomUtil {
    public static bool RandomProb(float p) => F("rollBoost") < p;
}
public enum BulletTags { None = 0, Drone = 1024, Guard = 8192, Intell = 16384 }
public enum ForceCritType { None, Crit, NoCrit }
public enum ElementType { Default, Physical, Energy, Other }
public enum DamageType { Shot, Indirect }
public enum DroneType { Striker, Guardian, Energy }
public enum FleetMemberCode { Aircraft, Drone, Guard, Intell }
public enum FleetAttrKey { ENEMY_ADV_DOWN, ENEMY_RES_DOWN, RESISTANCE, ADVANTAGE, FINAL_DMG_RED, GUARD_DOWN, ELEC_DOWN, REF_DOWN, BURN_DOWN }
public enum BattleAttrKey { CRIT_RESIST, PHYSIC_DEF, ENERGY_DEF, DEF }
public enum DmgDecorAttrKey { CRIT_DMG_RED, DMG_INC, DMG_RED, BRANCH_DMG_RED, ELEM_DMG_RED }
public enum DmgDecorStatus { D_TYPE_DMG_INC_STATUS }
public class BulletFeature {}
public class BulletVars {}
public class IntSet {
    public int CalcByBranch(BattleUnitBranches b) => Incoming ? 0 : I("branchAtk");
}
public class FloatSet {
    readonly float main, secondary;
    public int Count => 1;
    public FloatSet(float value = 0, float? alt = null) { main=value; secondary=alt??value; }
    public float this[int i] => i == 2 ? secondary : main;
    public float CalcByBranch(BattleUnitBranches b) => main;
    public float CalcByDamageType(DamageType d) => d == DamageType.Indirect ? secondary : main;
    public float CalcByEnemyIndDmgStack(IntSet s) => main;
    public float CalcByEnemyInIndDmgStatus(IntSet s) => main;
}
public class StatusValueSet {
    public float CalcStatusDmgInc(DamageType d) => Incoming ? 0 : F(d == DamageType.Indirect ? "indirectStatusDmgInc" : "statusDmgInc");
}
public class BattleUnitBranches { public int branch1 = 1, branch2 = 2; }
public class AttrBundle {
    public float GetFloat(FleetAttrKey key) => key switch {
        FleetAttrKey.ENEMY_ADV_DOWN => Incoming ? F("targetAdvDown") : F("enemyAdvDown"),
        FleetAttrKey.ENEMY_RES_DOWN => Incoming ? F("targetResistDown") : F("enemyResistDown"),
        FleetAttrKey.ADVANTAGE => Other("advantage"),
        FleetAttrKey.RESISTANCE => Other("resistance"),
        FleetAttrKey.FINAL_DMG_RED => Other("finalDmgRed"),
        FleetAttrKey.GUARD_DOWN => F("enemyGuardDown"),
        _ => F("enemyDroneTypeDown")
    };
    public float GetFloat(DmgDecorAttrKey key) => key switch {
        DmgDecorAttrKey.CRIT_DMG_RED => Other("critDmgRed"),
        DmgDecorAttrKey.DMG_INC => Incoming ? 0 : F("conditionDmgInc"),
        DmgDecorAttrKey.DMG_RED => Other("dmgRed"),
        _ => throw new ArgumentOutOfRangeException()
    };
    public float GetFloat(BattleAttrKey key) => key == BattleAttrKey.CRIT_RESIST ? Other("critResist") : throw new ArgumentOutOfRangeException();
    public int GetInt(BattleAttrKey key) => key switch {
        BattleAttrKey.PHYSIC_DEF => (int)Other("physicDef"),
        BattleAttrKey.ENERGY_DEF => (int)Other("energyDef"),
        BattleAttrKey.DEF => (int)Other("def"),
        _ => throw new ArgumentOutOfRangeException()
    };
    public FloatSet GetFloatSet(DmgDecorAttrKey key) => key == DmgDecorAttrKey.BRANCH_DMG_RED
        ? new FloatSet(Other("branchRed1"),Other("branchRed2")) : new FloatSet(Other("elementRed"));
    public StatusValueSet GetStatusValueSet(DmgDecorStatus key) => new StatusValueSet();
}
public class Buffs {
    public IntSet GetIndirectDmgBuffStack(int id) => new IntSet();
    public void GatherAttrsOnCondition(float hp, FleetMemberCode member, AttrBundle attrs, BulletVars vars) {}
}
public static class ObjectFactory<T> where T : new() {
    public static T Get() => new T();
    public static void Release(T x) {}
}
public class EntityAttrsData {
    public AttrBundle globCombinedAttrBundle = new AttrBundle();
    public AttrBundle GetCombinedArmorAttrBundle() => globCombinedAttrBundle;
    public float GetDodgeProb() => Other("dodge") + Other("forceDodge");
}
public class DamageContext {
    public EntityAttrsData enemyAttrsData = new EntityAttrsData();
    public BattleUnit enemyUnitProp = new BattleUnit();
    public Buffs enemyBuffCollector = new Buffs();
    public int enemyEntityId, playerFleetTag;
    public float enemyHpPct = 1;
}
public class BattleUnit { public BattleUnitBranches branches = new BattleUnitBranches(); }
public class BattleContext {
    public RunBattleData runBattleData = new RunBattleData();
}
public class RunBattleData {
    public int usedSkillCount => Incoming ? 0 : I("cardCount");
    public float GetPowerRatio(int tag) => power;
}
public class UserEquippedData {
    public long totalCombatPower = L("totalCombatPower");
    public bool IsMainStagePassed(int id) => F("stagePassed") > 0;
    public bool IsStageFinished(int id) => throw new NotSupportedException();
    public bool IsTowerStagePassed(int id) => throw new NotSupportedException();
}
public class StageData {
    public class Conf {
        public int id = 10001;
        public long[] powerImpactThreshold = new [] { L("powerImpactThreshold") };
        public long recommendCombatPower = L("recommendCombatPower");
    }
}
public class IStageDataProvider {
    public bool IsMainStage(int id) => true;
    public bool IsDailyStage(int id) => false;
    public bool IsTowerStage(int id) => false;
    public bool IsSpaceTravel(int id) => false;
}
public static class LongArray { public static bool IsNotNull(this long[] a) => a != null; }
public class BulletProperty {
    public BulletFeature feature = new BulletFeature();
    public BattleUnitBranches unitBranches = new BattleUnitBranches();
    public Buffs aircraftBuffColl = new Buffs(), buffColl = new Buffs();
    public CombinedFloatValue atk;
    public bool isPlayerBullet => !Incoming;
    public IntSet branchAtk = new IntSet();
    public FloatSet branchAtkP = new FloatSet(Shot("branchAtkP")), dTypeCrit = new FloatSet(Shot("typeCrit")),
        dTypeCritDmg = new FloatSet(Shot("typeCritDmg")), branchDmgInc = new FloatSet(Shot("branchDmgInc")),
        elemDmgInc = new FloatSet(Shot("elementDmgInc")), dTypeDmgInc = new FloatSet(Shot("typeDmgInc"), Shot("indirectTypeDmgInc")),
        idStatusStkDmgInc = new FloatSet(Shot("stackDmgInc")), inIdStatusDmgInc = new FloatSet(Shot("inStatusDmgInc"));
    public float crit = Own("crit"), critDmg = Own("critDmg"), advantage = Own("advantage"), resistance = Own("resistance"),
        enemyResistDown = Incoming ? F("enemyResistDown") : F("targetResistDown"),
        enemyAdvDown = Incoming ? F("enemyAdvDown") : F("targetAdvDown"), accurracy = Own("accuracy"),
        bulletWayAtkP = Shot("wayAtkP"), dmgInc = Own("dmgInc"), rndDmgInc = Shot("rndDmgInc"), rndDmgIncProb = Shot("rndDmgIncProb"),
        dmgMulByLife = F("lifeMultiplier"), dynDmgRatio = Shot("fieldBonus"), consumed = Shot("consumed"),
        guardUp = Shot("guardUp"), finalDmgInc = Own("finalDmgInc"),
        critTransSrc = F("critTransSrc"), critTransRatio = F("critTransRatio"),
        critDmgTransSrc = F("critDmgTransSrc"), critDmgTransRatio = F("critDmgTransRatio");
    public int physicAtk = (int)Own("physicAtk"), energyAtk = (int)Own("energyAtk");
    public float elecUp => F("droneTypeUp");
    public float burnUp => elecUp;
    public float refUp => elecUp;
    public int droneSlotIndex => Shot("droneSlot") > 0 ? 0 : -1;
    public int guardSlotIndex => Shot("guardSlot") > 0 ? 0 : -1;
    public bool forceRndDmg, useTransCrit = Shot("useTransCrit") > 0, dmgByCardCount = Shot("damageByCards") > 0, dmgByLife = !Incoming;
    public ForceCritType forceCritType;
    public DamageType damageType => DamageType.Shot;
    public ElementType elementType => (ElementType)Own("elementType");
    public DroneType droneType => (DroneType)I("droneFamily");
    public FleetMemberCode member => (FleetMemberCode)I("member");
    public BulletTags tags => droneSlotIndex >= 0 ? BulletTags.Drone : guardSlotIndex >= 0 ? BulletTags.Guard :
        Shot("intellTag") > 0 ? BulletTags.Intell : BulletTags.None;
    public float GetDmAtkAddn() => Incoming ? Own("dmAtkAddn") : F("dmAtkAddn")*F("presetMultiplier");
}
public static class Fixture {
    static Dictionary<string,double> values = new();
    static List<string> keys = new(), results = new();
    public static bool Incoming;
    public static float power;
    static string Enemy(string k) => "enemy" + char.ToUpperInvariant(k[0]) + k.Substring(1);
    public static float F(string key) => (float)values[key];
    public static int I(string key) => (int)values[key];
    public static long L(string key) => (long)values[key];
    public static float Shot(string k) => Incoming ? 0 : F(k);
    public static float Other(string k) => F(Incoming ? k : Enemy(k));
    public static float Own(string k) => F(Incoming ? Enemy(k) : k);
    static void Put(string key, double value) {
        keys.Add(key);
        // Avoid a decimal round-trip across two runtimes. Transfer each IEEE
        // 754 value as a 16-digit bit pattern, including promoted float values.
        results.Add(BitConverter.DoubleToInt64Bits(value).ToString("X16"));
    }
    static void Run(bool incoming, CombinedFloatValue attack) {
        Incoming = incoming;
        var context = new BattleContext();
        var target = new DamageContext();
        var p = new BulletProperty { atk = incoming ? new CombinedFloatValue { total = F("enemyAtk") } : attack };
        void Field(string k, double x) => Put(incoming ? Enemy(k) : k,x);
        Field("dodgeProb",DamageCalculator.CalDodgeProb(target.enemyAttrsData,p));
        long Hit(ForceCritType crit, bool boost, out DamageArgs result) {
            p.forceCritType = crit;
            p.forceRndDmg = boost;
            return DamageCalculator.Damage(context,p,target,out result);
        }
        // Force all four deterministic branches for integer comparison, then
        // check the configured flags with the supplied pair of uniform draws.
        var rnd = p.rndDmgIncProb;
        p.rndDmgIncProb = 0;
        var normal = Hit(ForceCritType.NoCrit, false, out var a);
        var critical = Hit(ForceCritType.Crit, false, out _);
        Field("rawCritRate",a.critRate);
        Field("critMultiplier",MathF.Max(1,a.critDmgRatio));
        Field("elementRatio",a.elemDmgRatio);
        Field("baseDamage",a.baseDmg);
        Field("finalRatio",a.finalDmgRatio);
        Put(incoming ? "receivedDamage" : "damage",normal);
        Put(incoming ? "receivedCriticalDamage" : "criticalDamage",critical);
        Put(incoming ? "enemyPowerRatio" : "powerDmgRatio",a.dynPart.powerRatio);
        Put(incoming ? "incomingRedRatio" : "dmgRedRatio",a.dmgRedRatio);
        if (!incoming) {
            Put("totalAtk",a.totalAtk);
            Put("cardMultiplier",a.dynPart.skillCardAddn);
            Put("dynamicRatio",a.dynDmgRatio);
            Put("dmgIncRatio",a.dmgIncRatio);
            Put("droneTypeRatio",p.droneSlotIndex>=0 ? a.dtDmgRatio : 1);
            Put("indirectDamage",DamageCalculator.IndirectDamage(a,DamageType.Indirect,F("indirectRatio"),out _));
            Put("boostedDamage",Hit(ForceCritType.NoCrit,true,out var boost));
            Put("boostedIncRatio",boost.dmgIncRatio);
            Put("boostedCriticalDamage",Hit(ForceCritType.Crit,true,out _));
        }
        p.rndDmgIncProb = rnd;
        Field("sample",Hit((ForceCritType)Own("forceCritType"),Shot("forceRndDmg")>0,out _));
        if (!incoming) {
            attack.allp += F("transformAtkP");
            attack.CalculateTotal();
            p.atk = attack;
            Hit(ForceCritType.NoCrit,false,out var transformed);
            Put("transformCombinedAtk",attack.total);
            Put("transformedAtk",transformed.totalAtk);
            Put("transformDamage",transformed.baseDmg);
        }
    }
    static void Main() {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        var columns = Console.ReadLine().Split('\t');
        bool first = true;
        string line;
        while ((line=Console.ReadLine()) != null) {
            var row = line.Split('\t');
            for (var j=0;j<columns.Length;j++) values[columns[j]]=double.Parse(row[j]);
            keys.Clear();
            results.Clear();
            var attack = new CombinedFloatValue {
                fi=F("fighterAtk"), fip=F("fighterAtkP"), av=F("aviatorAtk"), avp=F("aviatorAtkP"),
                ac=F("aceAtk"), acp=F("aceAtkP"), eq=F("equipAtk")+F("upgradeAtk"), eqp=F("equipAtkP"),
                all=F("atk"), allp=F("atkP")+F("suitAtkP"), dr=F("droneAtk"), ca=F("campAtk"),
                ms=F("mothershipAtk"), msp=F("mothershipAtkP"), mr=F("rankAtk"), ce=F("chipAtk")
            };
            var health = new CombinedLongValue {
                fi=L("fighterHp"), fip=F("fighterHpP"), av=L("aviatorHp"), avp=F("aviatorHpP"),
                ac=L("aceHp"), acp=F("aceHpP"), eq=L("equipHp")+L("upgradeHp"), eqp=F("equipHpP"),
                all=L("hp"), allp=F("hpP"), dr=L("droneHp"), ca=L("campHp"),
                ms=L("mothershipHp"), msp=F("mothershipHpP"), mr=L("rankHp"), ce=L("chipHp")
            };
            attack.CalculateTotal();
            health.CalculateTotal();
            power = PlayerUtil.CalcPowerRatio(new UserEquippedData(),new StageData.Conf(),new IStageDataProvider());
            Put("powerRatio",power);
            Put("combinedAtk",attack.total);
            Put("combinedHp",health.total);
            Run(false,attack);
            Run(true,attack);
            if (first) Console.WriteLine(string.Join("\t",keys));
            first=false;
            Console.WriteLine(string.Join("\t",results));
        }
    }
}
