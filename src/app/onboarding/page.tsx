"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
  ChevronRight,
  ChevronLeft,
  Sparkles,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { calculateAge, toTokyoDateString } from "@/lib/domain/date-utils";
import {
  BMR_FORMULA_REFERENCE,
  SAFETY_REFERENCES,
  compareDietPeriods,
  runDietSimulation,
} from "@/lib/domain/diet-simulation";
import {
  calculateAutoPfcTarget,
  calculatePfcFromRatios,
  calculatePfcFromWeightBasis,
  formatOneDecimal,
  getOfficialPfcRanges,
} from "@/lib/domain/pfc";
import { buildDri2025NutrientRules } from "@/lib/domain/nutrition";
import { generateId } from "@/lib/utils";
import type {
  BiologicalSex,
  FatInputMode,
  PfcMode,
  UserProfile,
  WeightBasisType,
  WorkActivityLevel,
} from "@/types/domain";

const PREFECTURES = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県",
  "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県",
  "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県",
  "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
];

const CONVENIENCE_STORES = ["セブン-イレブン", "ファミリーマート", "ローソン", "ミニストップ"];
const RESTAURANT_CHAINS = [
  "大戸屋",
  "やよい軒",
  "吉野家",
  "松屋",
  "すき家",
  "マクドナルド",
  "ガスト",
  "サイゼリヤ",
  "ロイヤルホスト",
];

export default function OnboardingPage() {
  const router = useRouter();
  const { state, updateProfile, saveDietGoal, saveNutritionTarget, addWeight } = useAppStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [form, setForm] = useState<UserProfile>(state.profile);
  const [additionalExerciseKcal, setAdditionalExerciseKcal] = useState<number>(0);

  // カンマ区切りテキスト入力バッファ
  const [favoriteText, setFavoriteText] = useState(state.profile.favoriteFoods.join("、"));
  const [dislikedText, setDislikedText] = useState(state.profile.dislikedFoods.join("、"));
  const [allergyText, setAllergyText] = useState(state.profile.allergies.join("、"));
  const [restrictionText, setRestrictionText] = useState(
    state.profile.dietaryRestrictions.join("、")
  );

  // PFC設定モード状態
  const [pfcMode, setPfcMode] = useState<PfcMode>(state.nutritionTarget.pfcMode || "auto");
  const [ratioP, setRatioP] = useState<number>(Math.round(state.nutritionTarget.proteinRatioPct));
  const [ratioF, setRatioF] = useState<number>(Math.round(state.nutritionTarget.fatRatioPct));
  const [ratioC, setRatioC] = useState<number>(Math.round(state.nutritionTarget.carbRatioPct));

  const [weightBasisType, setWeightBasisType] = useState<WeightBasisType>("current");
  const [proteinGPerKg, setProteinGPerKg] = useState<number>(1.6);
  const [fatInputMode, setFatInputMode] = useState<FatInputMode>("ratio");
  const [fatWeightModeVal, setFatWeightModeVal] = useState<number>(25);

  const [saving, setSaving] = useState(false);

  const today = toTokyoDateString();
  const age = useMemo(() => calculateAge(form.birthDate, today), [form.birthDate, today]);
  const officialPfc = useMemo(() => getOfficialPfcRanges(age), [age]);

  const simulation = useMemo(
    () =>
      runDietSimulation({
        age,
        biologicalSex: form.biologicalSex,
        heightCm: form.heightCm,
        currentWeightKg: form.currentWeightKg,
        targetWeightKg: form.targetWeightKg,
        startDate: today,
        targetDate: form.targetDate,
        workActivityLevel: form.workActivityLevel,
        averageDailySteps: form.averageDailySteps,
        exerciseDaysPerWeek: form.exerciseDaysPerWeek,
        exerciseMinutesPerSession: form.exerciseMinutesPerSession,
        additionalExerciseKcalPerDay: additionalExerciseKcal,
        isPregnantOrNursing: form.healthPreferences.isPregnantOrNursing,
        isUnderMedicalTreatment: form.healthPreferences.isUnderMedicalTreatment,
      }),
    [age, form, today, additionalExerciseKcal]
  );

  const periodComparisons = useMemo(
    () =>
      compareDietPeriods(
        {
          age,
          biologicalSex: form.biologicalSex,
          heightCm: form.heightCm,
          currentWeightKg: form.currentWeightKg,
          targetWeightKg: form.targetWeightKg,
          startDate: today,
          workActivityLevel: form.workActivityLevel,
          averageDailySteps: form.averageDailySteps,
          exerciseDaysPerWeek: form.exerciseDaysPerWeek,
          exerciseMinutesPerSession: form.exerciseMinutesPerSession,
          additionalExerciseKcalPerDay: additionalExerciseKcal,
          isPregnantOrNursing: form.healthPreferences.isPregnantOrNursing,
          isUnderMedicalTreatment: form.healthPreferences.isUnderMedicalTreatment,
        },
        form.targetDate
      ),
    [age, form, today, additionalExerciseKcal]
  );

  const targetCalForPfc = simulation.autoProposalStopped
    ? Math.round(simulation.maintenanceCaloriesKcal)
    : Math.max(1200, Math.round(simulation.targetDailyCaloriesKcal));

  const pfcResult = useMemo(() => {
    if (pfcMode === "auto") {
      return calculateAutoPfcTarget({
        targetCaloriesKcal: targetCalForPfc,
        age,
        biologicalSex: form.biologicalSex,
        currentWeightKg: form.currentWeightKg,
        targetWeightKg: form.targetWeightKg,
        exerciseDaysPerWeek: form.exerciseDaysPerWeek,
        healthPreferences: form.healthPreferences,
      });
    }
    if (pfcMode === "ratio") {
      return calculatePfcFromRatios({
        targetCaloriesKcal: targetCalForPfc,
        proteinRatioPct: ratioP,
        fatRatioPct: ratioF,
        carbRatioPct: ratioC,
        age,
      });
    }
    return calculatePfcFromWeightBasis({
      targetCaloriesKcal: targetCalForPfc,
      currentWeightKg: form.currentWeightKg,
      targetWeightKg: form.targetWeightKg,
      heightCm: form.heightCm,
      weightBasisType,
      proteinGPerKg,
      fatInputMode,
      fatValue: fatWeightModeVal,
      age,
    });
  }, [
    pfcMode,
    targetCalForPfc,
    age,
    form,
    ratioP,
    ratioF,
    ratioC,
    weightBasisType,
    proteinGPerKg,
    fatInputMode,
    fatWeightModeVal,
  ]);

  // 比率指定スライダーの合計100%自動制御
  const handleRatioChange = (key: "p" | "f" | "c", nextVal: number) => {
    const val = Math.max(5, Math.min(80, Math.round(nextVal)));
    if (key === "p") {
      const rem = 100 - val;
      const nextF = Math.min(ratioF, rem - 10);
      setRatioP(val);
      setRatioF(Math.max(10, nextF));
      setRatioC(100 - val - Math.max(10, nextF));
    } else if (key === "f") {
      const rem = 100 - val;
      const nextP = Math.min(ratioP, rem - 10);
      setRatioF(val);
      setRatioP(Math.max(10, nextP));
      setRatioC(100 - val - Math.max(10, nextP));
    } else {
      const rem = 100 - val;
      const nextP = Math.min(ratioP, rem - 10);
      setRatioC(val);
      setRatioP(Math.max(10, nextP));
      setRatioF(100 - val - Math.max(10, nextP));
    }
  };

  const splitTags = (raw: string) =>
    raw
      .split(/[、,・\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const toggleArrayItem = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const handleComplete = async () => {
    if (!simulation.canSaveAsRecommendedGoal && form.targetWeightKg < form.currentWeightKg) {
      return;
    }
    if (!pfcResult.isValid) return;

    setSaving(true);
    try {
      const updatedProfile: Partial<UserProfile> = {
        ...form,
        favoriteFoods: splitTags(favoriteText),
        dislikedFoods: splitTags(dislikedText),
        allergies: splitTags(allergyText),
        dietaryRestrictions: splitTags(restrictionText),
        onboardingCompleted: true,
      };
      await updateProfile(updatedProfile);

      await saveDietGoal({
        id: generateId("goal"),
        userId: form.id,
        isActive: true,
        startDate: simulation.startDate,
        targetDate: simulation.targetDate,
        startWeightKg: form.currentWeightKg,
        targetWeightKg: form.targetWeightKg,
        bmrKcal: simulation.bmrKcal,
        bmrFormula: BMR_FORMULA_REFERENCE.name,
        activityFactor: simulation.activityDetail.factor,
        tdeeKcal: simulation.tdeeKcal,
        totalDeficitKcal: simulation.totalEnergyDeficitKcal,
        dailyDeficitKcal: simulation.dailyEnergyDeficitKcal,
        dietDeficitKcal: simulation.dietAdjustmentDeficitKcal,
        additionalExerciseKcal: simulation.additionalExerciseKcalPerDay,
        targetDailyCaloriesKcal: targetCalForPfc,
        weeklyWeightLossKg: simulation.weeklyWeightLossKg,
        monthlyWeightLossKg: simulation.monthlyWeightLossKg,
        safetyStatus: simulation.safetyStatus,
        safetyNotes: simulation.safetyWarnings,
        createdAt: new Date().toISOString(),
      });

      const rules = buildDri2025NutrientRules({
        age,
        biologicalSex: form.biologicalSex,
        targetCaloriesKcal: pfcResult.targetCaloriesKcal,
        proteinG: pfcResult.proteinG,
        fatG: pfcResult.fatG,
        carbG: pfcResult.carbG,
        healthPreferences: form.healthPreferences,
      });

      await saveNutritionTarget({
        id: generateId("nt"),
        userId: form.id,
        isActive: true,
        pfcMode,
        targetCaloriesKcal: pfcResult.targetCaloriesKcal,
        proteinRatioPct: pfcResult.proteinRatioPct,
        fatRatioPct: pfcResult.fatRatioPct,
        carbRatioPct: pfcResult.carbRatioPct,
        proteinG: pfcResult.proteinG,
        fatG: pfcResult.fatG,
        carbG: pfcResult.carbG,
        weightBasisType: pfcMode === "weight_based" ? weightBasisType : undefined,
        proteinGPerKg: pfcMode === "weight_based" ? proteinGPerKg : undefined,
        fatInputMode: pfcMode === "weight_based" ? fatInputMode : undefined,
        nutrientRules: rules,
        referenceSource: "厚生労働省「日本人の食事摂取基準（2025年版・訂正反映版）」",
        createdAt: new Date().toISOString(),
      });

      // 初回体重記録がなければ現在体重を初期登録
      if (state.weights.length === 0) {
        await addWeight({
          id: generateId("w"),
          userId: form.id,
          measuredAt: new Date().toISOString(),
          measuredDate: today,
          weightKg: form.currentWeightKg,
          bodyFatPct: form.bodyFatPct,
          muscleMassKg: null,
          waistCm: null,
          memo: "初期プロフィール登録時",
        });
      }

      router.push("/");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">初期プロフィール・減量＆PFC目標設定</h1>
          <p className="text-xs text-muted-foreground">
            すべての項目は後から設定画面で自由に変更できます。個人の健康情報は必要最小限の範囲で管理します。
          </p>
        </div>
        <Badge variant="default">ステップ {step} / 5</Badge>
      </div>

      {/* ステップバー */}
      <div className="grid grid-cols-5 gap-1.5">
        {["1. 身体情報", "2. 生活習慣", "3. 食事・健康", "4. 減量比較", "5. PFC目標"].map(
          (label, i) => {
            const idx = (i + 1) as 1 | 2 | 3 | 4 | 5;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx)}
                className={`rounded-xl px-2 py-2 text-[11px] font-medium border text-center transition ${
                  step === idx
                    ? "bg-primary text-primary-foreground border-primary"
                    : step > idx
                    ? "bg-accent text-accent-foreground border-primary/20"
                    : "bg-card text-muted-foreground"
                }`}
              >
                {label}
              </button>
            );
          }
        )}
      </div>

      {/* Step 1: 身体情報 */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle>身体情報・減量目標</CardTitle>
            <CardDescription>
              基礎代謝・TDEE・栄養基準の算出に使用します（年齢は生年月日から自動計算されます）
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>表示名（任意）</Label>
              <Input
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder="例：たろう"
              />
            </div>
            <div className="space-y-1.5">
              <Label>生年月日（自動計算：{age}歳）</Label>
              <Input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>栄養基準・計算式に使用する性別</Label>
              <Select
                value={form.biologicalSex}
                onChange={(e) =>
                  setForm({ ...form, biologicalSex: e.target.value as BiologicalSex })
                }
              >
                <option value="male">男性</option>
                <option value="female">女性</option>
                <option value="other">その他（男女基準の中間値で算出）</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>身長 (cm)</Label>
              <Input
                type="number"
                step="0.1"
                value={form.heightCm}
                onChange={(e) => setForm({ ...form, heightCm: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>現在体重 (kg)</Label>
              <Input
                type="number"
                step="0.1"
                value={form.currentWeightKg}
                onChange={(e) =>
                  setForm({ ...form, currentWeightKg: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>体脂肪率 %（任意）</Label>
              <Input
                type="number"
                step="0.1"
                value={form.bodyFatPct ?? ""}
                placeholder="未入力可"
                onChange={(e) =>
                  setForm({
                    ...form,
                    bodyFatPct: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>
                目標体重 (kg)（目標減量幅：
                {(form.currentWeightKg - form.targetWeightKg).toFixed(1)}kg）
              </Label>
              <Input
                type="number"
                step="0.1"
                value={form.targetWeightKg}
                onChange={(e) =>
                  setForm({ ...form, targetWeightKg: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>目標達成日</Label>
              <Input
                type="date"
                value={form.targetDate}
                onChange={(e) => setForm({ ...form, targetDate: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: 生活習慣 */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle>生活習慣・活動レベル</CardTitle>
            <CardDescription>
              通常の運動習慣は活動係数に反映され、後の追加運動と二重計上されないよう管理されます
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>普段の仕事・活動形態</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { v: "sedentary", t: "デスクワーク中心", d: "座位が大部分" },
                  { v: "standing", t: "立ち仕事中心", d: "移動や立位が多い" },
                  { v: "active", t: "身体活動の多い仕事", d: "力仕事・活発な運動" },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() =>
                      setForm({ ...form, workActivityLevel: opt.v as WorkActivityLevel })
                    }
                    className={`rounded-xl border p-3 text-left transition ${
                      form.workActivityLevel === opt.v
                        ? "border-primary bg-accent"
                        : "bg-background hover:bg-secondary/50"
                    }`}
                  >
                    <div className="text-sm font-semibold">{opt.t}</div>
                    <div className="text-[11px] text-muted-foreground">{opt.d}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>週あたりの運動回数（回）</Label>
              <Input
                type="number"
                min={0}
                max={7}
                value={form.exerciseDaysPerWeek}
                onChange={(e) =>
                  setForm({ ...form, exerciseDaysPerWeek: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>1回あたりの運動時間（分）</Label>
              <Input
                type="number"
                min={0}
                max={300}
                value={form.exerciseMinutesPerSession}
                onChange={(e) =>
                  setForm({ ...form, exerciseMinutesPerSession: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>運動内容</Label>
              <Input
                value={form.exerciseDescription}
                onChange={(e) => setForm({ ...form, exerciseDescription: e.target.value })}
                placeholder="例：ウォーキング、筋トレ、ランニングなど"
              />
            </div>
            <div className="space-y-1.5">
              <Label>平均歩数（歩/日）</Label>
              <Input
                type="number"
                value={form.averageDailySteps}
                onChange={(e) =>
                  setForm({ ...form, averageDailySteps: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>平均睡眠時間（時間）</Label>
              <Input
                type="number"
                step="0.5"
                value={form.averageSleepHours}
                onChange={(e) =>
                  setForm({ ...form, averageSleepHours: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>普段の食事回数（回/日）</Label>
              <Input
                type="number"
                min={1}
                max={6}
                value={form.usualMealsPerDay}
                onChange={(e) =>
                  setForm({ ...form, usualMealsPerDay: Number(e.target.value) || 3 })
                }
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: 食事に関する情報 & 健康に関する任意設定 */}
      {step === 3 && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>食事の好み・アレルギー・食費予算</CardTitle>
              <CardDescription>
                アレルギーや食事制限はAI提案のランキングより最優先で除外されます
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>好きな食材（読点・カンマ区切り）</Label>
                <Input
                  value={favoriteText}
                  onChange={(e) => setFavoriteText(e.target.value)}
                  placeholder="例：鶏むね肉、鮭、納豆、ブロッコリー"
                />
              </div>
              <div className="space-y-1.5">
                <Label>苦手な食材</Label>
                <Input
                  value={dislikedText}
                  onChange={(e) => setDislikedText(e.target.value)}
                  placeholder="例：パクチー、レバー"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-red-600 dark:text-red-400">食物アレルギー（最優先除外）</Label>
                <Input
                  value={allergyText}
                  onChange={(e) => setAllergyText(e.target.value)}
                  placeholder="例：えび、かに、そば、ピーナッツ"
                />
              </div>
              <div className="space-y-1.5">
                <Label>食事制限</Label>
                <Input
                  value={restrictionText}
                  onChange={(e) => setRestrictionText(e.target.value)}
                  placeholder="例：アルコール不可、生魚不可"
                />
              </div>
              <div className="space-y-1.5">
                <Label>居住する都道府県（商品地域差の参考）</Label>
                <Select
                  value={form.prefecture}
                  onChange={(e) => setForm({ ...form, prefecture: e.target.value })}
                >
                  {PREFECTURES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>自炊 / 外食 / コンビニ頻度</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  <Input
                    value={form.homeCookingFrequency}
                    onChange={(e) => setForm({ ...form, homeCookingFrequency: e.target.value })}
                    placeholder="自炊"
                  />
                  <Input
                    value={form.diningOutFrequency}
                    onChange={(e) => setForm({ ...form, diningOutFrequency: e.target.value })}
                    placeholder="外食"
                  />
                  <Input
                    value={form.convenienceStoreFrequency}
                    onChange={(e) =>
                      setForm({ ...form, convenienceStoreFrequency: e.target.value })
                    }
                    placeholder="コンビニ"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>月間食費予算（円）</Label>
                <Input
                  type="number"
                  step={1000}
                  value={form.monthlyFoodBudgetJpy}
                  onChange={(e) =>
                    setForm({ ...form, monthlyFoodBudgetJpy: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>1食あたりの希望予算（円）</Label>
                <Input
                  type="number"
                  step={50}
                  value={form.perMealBudgetJpy}
                  onChange={(e) =>
                    setForm({ ...form, perMealBudgetJpy: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label>よく利用するコンビニ</Label>
                <div className="flex flex-wrap gap-1.5">
                  {CONVENIENCE_STORES.map((s) => {
                    const active = form.preferredConvenienceStores.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            preferredConvenienceStores: toggleArrayItem(
                              form.preferredConvenienceStores,
                              s
                            ),
                          })
                        }
                        className={`rounded-full px-3 py-1 text-xs border transition ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label>よく利用する飲食チェーン</Label>
                <div className="flex flex-wrap gap-1.5">
                  {RESTAURANT_CHAINS.map((c) => {
                    const active = form.preferredRestaurantChains.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            preferredRestaurantChains: toggleArrayItem(
                              form.preferredRestaurantChains,
                              c
                            ),
                          })
                        }
                        className={`rounded-full px-3 py-1 text-xs border transition ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground"
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>健康に関する任意設定・安全確認</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                {[
                  { key: "reduceSalt", label: "塩分を控えたい（上限6.0g未満目安）" },
                  { key: "reduceFat", label: "脂質を控えたい" },
                  { key: "reduceSaturatedFat", label: "飽和脂肪酸を控えたい" },
                  { key: "increaseFiber", label: "食物繊維を増やしたい" },
                  { key: "maintainMuscle", label: "筋肉量を維持したい" },
                  { key: "isPregnantOrNursing", label: "妊娠中または授乳中（自動減量提案を停止）" },
                  { key: "isUnderMedicalTreatment", label: "現在治療中（医師の指示を最優先）" },
                ].map((item) => {
                  const k = item.key as keyof typeof form.healthPreferences;
                  const checked = Boolean(form.healthPreferences[k]);
                  return (
                    <label
                      key={item.key}
                      className="flex items-center gap-2 rounded-xl border p-2.5 cursor-pointer hover:bg-secondary/40"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            healthPreferences: {
                              ...form.healthPreferences,
                              [k]: e.target.checked,
                            },
                          })
                        }
                        className="h-4 w-4 accent-primary"
                      />
                      <span className="text-xs">{item.label}</span>
                    </label>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                <Label>医師から指示された栄養目標（任意）</Label>
                <Input
                  value={form.healthPreferences.doctorOrderedTargets}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      healthPreferences: {
                        ...form.healthPreferences,
                        doctorOrderedTargets: e.target.value,
                      },
                    })
                  }
                  placeholder="例：食塩6g未満、1日1,800kcal目安など"
                />
              </div>
              <div className="space-y-1.5">
                <Label>その他の注意事項（任意）</Label>
                <Textarea
                  value={form.healthPreferences.otherNotes}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      healthPreferences: {
                        ...form.healthPreferences,
                        otherNotes: e.target.value,
                      },
                    })
                  }
                  placeholder="体調や食事の工夫など"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 4: ダイエットシミュレーション比較 */}
      {step === 4 && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>ダイエットシミュレーション（リアルタイム計算）</CardTitle>
              <CardDescription>
                体脂肪1kgあたり約7,000kcalとして概算。体重変化はあくまで推定値です。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* 主要メトリクス */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-secondary/60 p-3">
                  <div className="text-[11px] text-muted-foreground">現在BMI</div>
                  <div className="text-xl font-bold">{simulation.bmi.toFixed(1)}</div>
                  <div className="text-[10px] text-muted-foreground">
                    目標BMI {simulation.targetBmi.toFixed(1)}
                  </div>
                </div>
                <div className="rounded-xl bg-secondary/60 p-3">
                  <div className="text-[11px] text-muted-foreground">推定基礎代謝(BMR)</div>
                  <div className="text-xl font-bold">{Math.round(simulation.bmrKcal)} kcal</div>
                  <div className="text-[10px] text-muted-foreground">Mifflin-St Jeor式</div>
                </div>
                <div className="rounded-xl bg-secondary/60 p-3">
                  <div className="text-[11px] text-muted-foreground">推定消費(TDEE/維持)</div>
                  <div className="text-xl font-bold">{Math.round(simulation.tdeeKcal)} kcal</div>
                  <div className="text-[10px] text-muted-foreground">
                    係数 {simulation.activityDetail.factor}
                  </div>
                </div>
                <div className="rounded-xl bg-primary/10 border border-primary/20 p-3">
                  <div className="text-[11px] text-primary font-medium">1日目標摂取カロリー</div>
                  <div className="text-xl font-bold text-primary">
                    {Math.round(simulation.targetDailyCaloriesKcal)} kcal
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    1日赤字 {Math.round(simulation.dailyEnergyDeficitKcal)} kcal
                  </div>
                </div>
              </div>

              {/* 期間と新規追加運動の調整（二重計上防止の説明付き） */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border p-3">
                <div className="space-y-1.5">
                  <Label>目標達成予定日（任意期間指定）</Label>
                  <Input
                    type="date"
                    value={form.targetDate}
                    onChange={(e) => setForm({ ...form, targetDate: e.target.value })}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    実日数：{simulation.totalDays}日 ／ 週ペース：
                    {simulation.weeklyWeightLossKg.toFixed(2)}kg ／ 月ペース：
                    {simulation.monthlyWeightLossKg.toFixed(2)}kg
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>これから「新規に追加する」運動消費 (kcal/日)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={600}
                    step={25}
                    value={additionalExerciseKcal}
                    onChange={(e) => setAdditionalExerciseKcal(Number(e.target.value) || 0)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    ※ステップ2の既存運動習慣はTDEE活動係数に計上済みのため二重計上しないでください。
                    食事調整分：{Math.round(simulation.dietAdjustmentDeficitKcal)} kcal/日
                  </p>
                </div>
              </div>

              {/* 安全性判定アラート */}
              {simulation.safetyWarnings.length > 0 && (
                <div
                  className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                    simulation.safetyStatus === "blocked"
                      ? "border-red-300 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
                      : "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {simulation.safetyStatus === "blocked" ? (
                      <ShieldAlert className="h-4 w-4" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                    <span>
                      {simulation.safetyStatus === "blocked"
                        ? "安全基準超過：この計画は推奨目標として保存できません"
                        : "安全上の注意"}
                    </span>
                  </div>
                  <ul className="list-disc pl-4 space-y-1">
                    {simulation.safetyWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                  {simulation.alternativeSuggestions.length > 0 && (
                    <div className="pt-1 border-t border-current/20">
                      <div className="font-semibold mb-1">代替案のご提案：</div>
                      <ul className="list-disc pl-4 space-y-1">
                        {simulation.alternativeSuggestions.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* 複数期間比較カード（1/2/3/4/6/12ヶ月） */}
              <div>
                <h3 className="text-sm font-semibold mb-2">期間別シミュレーション比較（タップで選択）</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {periodComparisons.map((item) => {
                    const selected = form.targetDate === item.targetDate;
                    const s = item.simulation;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => setForm({ ...form, targetDate: item.targetDate })}
                        className={`rounded-xl border p-3 text-left transition ${
                          selected
                            ? "border-primary bg-accent ring-1 ring-primary"
                            : "bg-card hover:bg-secondary/50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{item.label}</span>
                          <Badge
                            variant={
                              s.safetyStatus === "blocked"
                                ? "danger"
                                : s.safetyStatus === "caution"
                                ? "warning"
                                : "success"
                            }
                          >
                            {s.burdenLabel}
                          </Badge>
                        </div>
                        <div className="text-base font-bold mt-1">
                          {Math.round(s.targetDailyCaloriesKcal)} kcal/日
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          週 {s.weeklyWeightLossKg.toFixed(2)}kg ／ {item.targetDate}
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {s.feasibilityLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 体重推移予測グラフ */}
              <div>
                <h3 className="text-sm font-semibold mb-2">体重推移の予測グラフ（推定）</h3>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={simulation.weightProjection}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => String(v).slice(5)} />
                      <YAxis
                        domain={["dataMin - 1", "dataMax + 1"]}
                        tick={{ fontSize: 10 }}
                        unit="kg"
                      />
                      <Tooltip formatter={(val: number) => [`${val} kg`, "予測体重（推定）"]} />
                      <Line
                        type="monotone"
                        dataKey="projectedWeightKg"
                        stroke="#16A34A"
                        strokeWidth={2.5}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 計算式・出典の明示 */}
              <div className="rounded-xl bg-secondary/50 p-3 text-[11px] text-muted-foreground space-y-1">
                <div className="flex items-center gap-1 font-semibold text-foreground">
                  <Info className="h-3.5 w-3.5" /> 計算式・活動係数・公的出典
                </div>
                <p>・基礎代謝：{BMR_FORMULA_REFERENCE.name}（{BMR_FORMULA_REFERENCE.citation}）</p>
                <p>・活動係数：{simulation.activityDetail.levelLabel}（{simulation.activityDetail.citation}）</p>
                {SAFETY_REFERENCES.map((r, i) => (
                  <p key={i}>・安全基準出典：{r}</p>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 5: PFCバランス目標設定（3モード） */}
      {step === 5 && (
        <Card>
          <CardHeader>
            <CardTitle>PFCバランス・栄養目標の設定</CardTitle>
            <CardDescription>
              目標摂取カロリー {targetCalForPfc} kcal を基準に、P=4kcal/g・F=9kcal/g・C=4kcal/g で厳密計算します
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* 3つの設定モード */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "auto", label: "A. 自動設定", desc: "食事摂取基準準拠" },
                { id: "ratio", label: "B. 比率指定", desc: "P/F/C%を自由設定" },
                { id: "weight_based", label: "C. 体重基準", desc: "Pを体重×係数で算出" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPfcMode(m.id as PfcMode)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    pfcMode === m.id
                      ? "border-primary bg-accent ring-1 ring-primary"
                      : "bg-card hover:bg-secondary/50"
                  }`}
                >
                  <div className="text-xs font-bold">{m.label}</div>
                  <div className="text-[10px] text-muted-foreground">{m.desc}</div>
                </button>
              ))}
            </div>

            {pfcMode === "ratio" && (
              <div className="space-y-3 rounded-xl border p-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "設定例: 20/25/55", p: 20, f: 25, c: 55 },
                    { label: "設定例: 25/25/50", p: 25, f: 25, c: 50 },
                    { label: "設定例: 30/20/50", p: 30, f: 20, c: 50 },
                  ].map((ex) => (
                    <Button
                      key={ex.label}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setRatioP(ex.p);
                        setRatioF(ex.f);
                        setRatioC(ex.c);
                      }}
                    >
                      {ex.label}
                    </Button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  ※上記は設定例であり一律の推奨値ではありません。合計100%になるよう自動調整されます。
                </p>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-blue-600">
                      <span>たんぱく質 (P)：{ratioP}%</span>
                      <span>公的範囲: {officialPfc.protein.min}〜{officialPfc.protein.max}%</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="range"
                        min={10}
                        max={45}
                        value={ratioP}
                        onChange={(e) => handleRatioChange("p", Number(e.target.value))}
                        className="flex-1 accent-blue-600"
                      />
                      <Input
                        type="number"
                        className="w-20 h-8 text-xs"
                        value={ratioP}
                        onChange={(e) => handleRatioChange("p", Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-orange-600">
                      <span>脂質 (F)：{ratioF}%</span>
                      <span>公的範囲: {officialPfc.fat.min}〜{officialPfc.fat.max}%</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="range"
                        min={10}
                        max={45}
                        value={ratioF}
                        onChange={(e) => handleRatioChange("f", Number(e.target.value))}
                        className="flex-1 accent-orange-600"
                      />
                      <Input
                        type="number"
                        className="w-20 h-8 text-xs"
                        value={ratioF}
                        onChange={(e) => handleRatioChange("f", Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-green-600">
                      <span>炭水化物 (C)：{ratioC}%</span>
                      <span>公的範囲: {officialPfc.carb.min}〜{officialPfc.carb.max}%</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="range"
                        min={15}
                        max={75}
                        value={ratioC}
                        onChange={(e) => handleRatioChange("c", Number(e.target.value))}
                        className="flex-1 accent-green-600"
                      />
                      <Input
                        type="number"
                        className="w-20 h-8 text-xs"
                        value={ratioC}
                        onChange={(e) => handleRatioChange("c", Number(e.target.value))}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {pfcMode === "weight_based" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border p-3.5">
                <div className="space-y-1.5">
                  <Label>たんぱく質計算に使用する体重</Label>
                  <Select
                    value={weightBasisType}
                    onChange={(e) => setWeightBasisType(e.target.value as WeightBasisType)}
                  >
                    <option value="current">現在体重（{form.currentWeightKg}kg）</option>
                    <option value="target">目標体重（{form.targetWeightKg}kg）</option>
                    <option value="reference">
                      基準体重 BMI22（{(22 * Math.pow(form.heightCm / 100, 2)).toFixed(1)}kg）
                    </option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>たんぱく質係数 (g / kg体重)</Label>
                  <Input
                    type="number"
                    step="0.1"
                    min={0.8}
                    max={3.0}
                    value={proteinGPerKg}
                    onChange={(e) => setProteinGPerKg(Number(e.target.value) || 1.2)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>脂質の指定方法</Label>
                  <Select
                    value={fatInputMode}
                    onChange={(e) => {
                      const next = e.target.value as FatInputMode;
                      setFatInputMode(next);
                      setFatWeightModeVal(next === "ratio" ? 25 : 55);
                    }}
                  >
                    <option value="ratio">総エネルギー比率（%）</option>
                    <option value="grams">グラム数（g）</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>脂質設定値（{fatInputMode === "ratio" ? "%" : "g"}）</Label>
                  <Input
                    type="number"
                    step="1"
                    value={fatWeightModeVal}
                    onChange={(e) => setFatWeightModeVal(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
            )}

            {/* PFC 計算結果サマリーカード */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-900 p-3 text-center">
                <div className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                  たんぱく質 (P)
                </div>
                <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                  {formatOneDecimal(pfcResult.proteinG)}g
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {formatOneDecimal(pfcResult.proteinRatioPct)}% / {Math.round(pfcResult.proteinG * 4)}kcal
                </div>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 dark:bg-orange-950/30 dark:border-orange-900 p-3 text-center">
                <div className="text-xs font-semibold text-orange-700 dark:text-orange-300">
                  脂質 (F)
                </div>
                <div className="text-2xl font-bold text-orange-600 dark:text-orange-400 mt-0.5">
                  {formatOneDecimal(pfcResult.fatG)}g
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {formatOneDecimal(pfcResult.fatRatioPct)}% / {Math.round(pfcResult.fatG * 9)}kcal
                </div>
              </div>
              <div className="rounded-xl border border-green-200 bg-green-50/70 dark:bg-green-950/30 dark:border-green-900 p-3 text-center">
                <div className="text-xs font-semibold text-green-700 dark:text-green-300">
                  炭水化物 (C)
                </div>
                <div className="text-2xl font-bold text-green-600 dark:text-green-400 mt-0.5">
                  {formatOneDecimal(pfcResult.carbG)}g
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {formatOneDecimal(pfcResult.carbRatioPct)}% / {Math.round(pfcResult.carbG * 4)}kcal
                </div>
              </div>
            </div>

            <div className="text-xs text-muted-foreground">{pfcResult.basisDescription}</div>

            {pfcResult.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                <div className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" /> PFC配分に関する注意
                </div>
                {pfcResult.warnings.map((w, i) => (
                  <p key={i}>・{w}</p>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* フッター操作 */}
      <div className="flex items-center justify-between pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4 | 5)}
        >
          <ChevronLeft className="h-4 w-4" /> 戻る
        </Button>

        {step < 5 ? (
          <Button
            type="button"
            onClick={() => setStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5)}
          >
            次へ <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            disabled={
              saving ||
              !pfcResult.isValid ||
              (!simulation.canSaveAsRecommendedGoal && form.targetWeightKg < form.currentWeightKg)
            }
            onClick={handleComplete}
          >
            <CheckCircle2 className="h-4 w-4" />
            {saving ? "保存中..." : "この目標でスタートする"}
          </Button>
        )}
      </div>

      {!simulation.canSaveAsRecommendedGoal && step === 5 && (
        <p className="text-xs text-red-600 text-right">
          ※ステップ4の減量計画が安全基準を超過しているため保存できません。ステップ4に戻って期間を延ばしてください。
        </p>
      )}
    </div>
  );
}
