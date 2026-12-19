"use client";

import React, { useMemo, useRef, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  Upload,
  Sparkles,
  Plus,
  Trash2,
  Search,
  Star,
  History,
  Barcode,
  Receipt,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  ExternalLink,
  CopyCheck,
  UtensilsCrossed,
  Zap,
  MessageCircleQuestion,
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
import { useNutritionChat } from "@/components/chat/NutritionChatProvider";
import { compressAndStripExif, type ProcessedImageResult } from "@/lib/security/image-processor";
import {
  createEmptyNutrients,
  JAPAN_FOOD_MASTER,
} from "@/lib/domain/food-master-data";
import {
  applyBatchServingsToItems,
  buildMealRecordFromFavorite,
  calculateMealTotals,
  recalculateMealItem,
  sumNutrients,
} from "@/lib/domain/nutrition";
import { buildPreMealSimulation } from "@/lib/domain/meal-ranking";
import { formatOneDecimal } from "@/lib/domain/pfc";
import {
  COST_CATEGORY_LABELS,
  PRICE_SOURCE_LABELS,
  calculateHomeCookingItemCost,
} from "@/lib/domain/cost";
import { getMonthBounds, isoToTokyoDate, toTokyoDateString } from "@/lib/domain/date-utils";
import { formatYen, generateId } from "@/lib/utils";
import type {
  CostCategory,
  FavoriteMealRecord,
  MealItemRecord,
  MealRecord,
  MealType,
  PriceSource,
  ProductMasterRecord,
} from "@/types/domain";

type InputMode = "photo" | "text" | "product" | "favorites" | "past";

interface StagedPhoto extends ProcessedImageResult {
  id: string;
  kind: "meal" | "package" | "nutrition_label" | "receipt" | "barcode";
}

function NewMealInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    state,
    isLocalPreviewMode,
    currentMonthApiCostJpy,
    addMeal,
    addFavoriteMeal,
    deleteFavoriteMeal,
    addExpense,
    updateProfile,
    recordApiUsage,
  } = useAppStore();
  const { openChat } = useNutritionChat();

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const today = toTokyoDateString();
  const initialTab = searchParams.get("tab");
  const [inputMode, setInputMode] = useState<InputMode>(
    initialTab === "favorites" ||
      initialTab === "text" ||
      initialTab === "product" ||
      initialTab === "past"
      ? initialTab
      : "photo"
  );

  // 食事メタ情報
  const [mealDate, setMealDate] = useState<string>(today);
  const [mealTime, setMealTime] = useState<string>(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  });
  const [mealType, setMealType] = useState<MealType>(() => {
    const h = new Date().getHours();
    if (h < 10) return "breakfast";
    if (h < 15) return "lunch";
    if (h < 21) return "dinner";
    return "late_night";
  });
  const [title, setTitle] = useState<string>("");
  const [storeName, setStoreName] = useState<string>("");
  const [costCategory, setCostCategory] = useState<CostCategory>("home_cooking");
  const [actualPaidText, setActualPaidText] = useState<string>("");
  const [costSource, setCostSource] = useState<PriceSource>("unknown");
  const [notes, setNotes] = useState<string>("");
  const [saveAsFavorite, setSaveAsFavorite] = useState<boolean>(false);

  // まとめ作り・鍋の分割設定（1回でN食分作って1/N食分を試算）
  const [batchServings, setBatchServings] = useState<number>(1);
  const [batchTotalCostText, setBatchTotalCostText] = useState<string>("");
  const [recordBatchExpenseNow, setRecordBatchExpenseNow] = useState<boolean>(false);

  // 写真・テキスト・商品検索
  const [photos, setPhotos] = useState<StagedPhoto[]>([]);
  const [photoRelation, setPhotoRelation] = useState<"same_dish" | "separate_dishes" | "auto">("auto");
  const [textInput, setTextInput] = useState<string>("");
  const [productQuery, setProductQuery] = useState<string>("");
  const [janCode, setJanCode] = useState<string>("");
  const [productCandidates, setProductCandidates] = useState<ProductMasterRecord[]>([]);
  const [productSearchNote, setProductSearchNote] = useState<string>("");

  // 解析結果・食材リスト
  const [items, setItems] = useState<MealItemRecord[]>([]);
  const [aiReasoning, setAiReasoning] = useState<string>("");
  const [aiConfidence, setAiConfidence] = useState<number | null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<
    Array<{ question: string; options: string[]; targetItemName: string | null }>
  >([]);

  // 食品マスタ追加検索
  const [foodSearch, setFoodSearch] = useState<string>("");

  // ローディング・エラー・重複送信防止
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [analysisStepMsg, setAnalysisStepMsg] = useState<string>("");
  const [searchingProduct, setSearchingProduct] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // 食事前シミュレーション用の当日既存データ
  const todayExistingMeals = useMemo(
    () => state.meals.filter((m) => m.mealDate === mealDate),
    [state.meals, mealDate]
  );
  const todayBeforeTotals = useMemo(
    () => sumNutrients(todayExistingMeals.map((m) => m.totals)),
    [todayExistingMeals]
  );
  const todayCostBeforeJpy = useMemo(
    () =>
      todayExistingMeals.reduce(
        (acc, m) => acc + (m.actualPaidJpy ?? m.consumedCostJpy ?? 0),
        0
      ),
    [todayExistingMeals]
  );

  const draftTotals = useMemo(() => calculateMealTotals(items), [items]);
  const estimatedConsumedCostJpy = useMemo(() => {
    if (batchServings > 1) {
      const batchTotal =
        batchTotalCostText.trim() !== "" && !Number.isNaN(Number(batchTotalCostText))
          ? Math.max(0, Number(batchTotalCostText))
          : null;
      return applyBatchServingsToItems(items, batchServings, batchTotal).perServingCostJpy;
    }
    if (actualPaidText !== "" && !Number.isNaN(Number(actualPaidText))) {
      return Math.round(Number(actualPaidText));
    }
    const known = items.filter((i) => i.estimatedCostJpy !== null);
    if (known.length === 0) return null;
    return known.reduce((acc, i) => acc + (i.estimatedCostJpy ?? 0), 0);
  }, [actualPaidText, items, batchServings, batchTotalCostText]);

  const monthBounds = getMonthBounds(mealDate);
  const preMealSim = useMemo(
    () =>
      buildPreMealSimulation({
        todayBeforeTotals,
        draftItems: items,
        draftCostJpy: estimatedConsumedCostJpy,
        todayCostBeforeJpy,
        dailyBudgetJpy: state.profile.monthlyFoodBudgetJpy / monthBounds.daysInMonth,
        target: state.nutritionTarget,
      }),
    [
      todayBeforeTotals,
      items,
      estimatedConsumedCostJpy,
      todayCostBeforeJpy,
      state.profile.monthlyFoodBudgetJpy,
      monthBounds.daysInMonth,
      state.nutritionTarget,
    ]
  );

  // ファイル選択 → EXIF削除＆圧縮
  const handleFilesSelected = async (
    fileList: FileList | null,
    defaultKind: StagedPhoto["kind"] = "meal"
  ) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const added: StagedPhoto[] = [];
    for (const file of Array.from(fileList).slice(0, 5 - photos.length)) {
      try {
        const processed = await compressAndStripExif(file);
        added.push({
          ...processed,
          id: generateId("img"),
          kind: defaultKind,
        });
        // 最初の写真の撮影日時を初期値に利用
        if (photos.length === 0 && added.length === 1 && processed.capturedAtIso) {
          setMealDate(isoToTokyoDate(processed.capturedAtIso));
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "画像の読み込みに失敗しました。");
      }
    }
    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
      setInfoMsg("位置情報などのEXIFを削除し、画像を軽量化しました。");
    }
  };

  // AI画像・テキスト解析の実行
  const handleRunAiAnalysis = async () => {
    setErrorMsg(null);
    setInfoMsg(null);

    if (photos.length === 0 && !textInput.trim()) {
      setErrorMsg("写真を追加するか、料理名・食材テキストを入力してください。");
      return;
    }

    if (photos.length > 0 && !state.profile.aiImageConsentAccepted) {
      setErrorMsg(
        "AI解析のため外部AI（Gemini API）へ画像を送信します。下の同意チェックをオンにしてください。"
      );
      return;
    }

    // レシート写真のみの場合はレシート専用エンドポイントへ
    const isReceiptOnly = photos.length > 0 && photos.every((p) => p.kind === "receipt");

    setAnalyzing(true);
    setAnalysisStepMsg("画像を検証し、AI解析サーバーへ送信しています...");

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      if (isReceiptOnly) {
        setAnalysisStepMsg("レシートから食品明細と金額を読み取り中（決済情報は除外）...");
        const res = await fetch("/api/ai/analyze-receipt", {
          method: "POST",
          headers,
          body: JSON.stringify({
            base64: photos[0].base64,
            mimeType: photos[0].mimeType,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "レシート解析に失敗しました。");

        const r = data.receipt;
        if (r.storeName) setStoreName(r.storeName);
        if (r.totalAmountJpy !== null) {
          setActualPaidText(String(Math.round(r.totalAmountJpy)));
          setCostSource("receipt");
        }
        if (r.category) setCostCategory(r.category);
        if (r.purchasedDate) setMealDate(r.purchasedDate);
        setTitle(`${r.storeName ?? "レシート"}の購入品`);
        if (data.usage) {
          recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
        }
        setInfoMsg("レシートから金額と店舗情報を読み取りました。必要に応じて食材・支出として保存できます。");
        return;
      }

      setAnalysisStepMsg("料理・食材・分量・栄養成分表示を構造化解析中...");
      const res = await fetch("/api/ai/analyze-meal", {
        method: "POST",
        headers,
        body: JSON.stringify({
          images: photos.map((p) => ({
            base64: p.base64,
            mimeType: p.mimeType,
            sha256: p.sha256,
            kind: p.kind,
          })),
          textDescription: textInput,
          photoRelationHint: photoRelation,
          monthlyBudgetJpy: state.profile.monthlyApiBudgetJpy,
          currentMonthSpentJpy: currentMonthApiCostJpy,
          stopOnBudgetReached: state.profile.stopAiOnBudgetReached,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "AI解析に失敗しました。");
      }

      setAnalysisStepMsg("日本食品標準成分表ベースで栄養成分を計算中...");
      if (data.dishTitle) setTitle(data.dishTitle);
      if (data.storeName) setStoreName(data.storeName);
      if (data.costCategory) setCostCategory(data.costCategory);
      if (data.estimatedTotalPriceJpy !== null && data.estimatedTotalPriceJpy !== undefined) {
        setActualPaidText(String(Math.round(data.estimatedTotalPriceJpy)));
        setCostSource(data.priceSource || "ai_estimate");
      }
      if (Array.isArray(data.items)) {
        const nextItems =
          batchServings > 1
            ? applyBatchServingsToItems(data.items, batchServings).perServingItems
            : data.items;
        setItems(nextItems);
      }
      setAiReasoning(data.reasoning || "");
      setAiConfidence(typeof data.confidence === "number" ? data.confidence : null);
      setFollowUpQuestions(data.followUpQuestions || []);

      if (data.usage) {
        recordApiUsage({ ...data.usage, searchGrounded: false, status: "success" });
      }
      setInfoMsg(
        data.cacheHit
          ? "同一画像の解析キャッシュを再利用しました（API費用0円）。"
          : "解析が完了しました。下の確認・修正エリアと食事前シミュレーションを確認して保存してください。"
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "解析に失敗しました。写真と入力内容は保持されているため、下から手動で食材を追加して保存できます。"
      );
    } finally {
      setAnalyzing(false);
      setAnalysisStepMsg("");
    }
  };

  // 商品検索（コンビニ・外食チェーン・JANコード）
  const handleProductSearch = async () => {
    if (!productQuery.trim() && !janCode.trim()) return;
    setSearchingProduct(true);
    setErrorMsg(null);
    setProductSearchNote("");

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isLocalPreviewMode) headers["x-meal-compass-preview"] = "1";

      const res = await fetch("/api/products/search", {
        method: "POST",
        headers,
        body: JSON.stringify({
          query: productQuery.trim() || janCode.trim(),
          janCode: janCode.trim() || undefined,
          prefecture: state.profile.prefecture,
        }),
      });
      const data = await res.json();
      setProductCandidates(data.candidates ?? []);
      setProductSearchNote(data.note ?? "");
      if (data.usage) {
        recordApiUsage({ ...data.usage, status: "success" });
      }
    } catch {
      setProductSearchNote("商品検索に接続できませんでした。手動または食品成分表から登録できます。");
    } finally {
      setSearchingProduct(false);
    }
  };

  // 検索した商品を食事アイテムに追加（公式情報優先、食材との二重計上なし）
  const applyProductCandidate = (prod: ProductMasterRecord) => {
    const weightG = prod.netWeightG ?? 100;
    const factor = 100 / Math.max(1, weightG);
    const per100 = createEmptyNutrients();
    per100.officialCalories =
      prod.nutrients.officialCalories !== null ? prod.nutrients.officialCalories * factor : null;
    per100.protein = prod.nutrients.protein !== null ? prod.nutrients.protein * factor : null;
    per100.fat = prod.nutrients.fat !== null ? prod.nutrients.fat * factor : null;
    per100.carb = prod.nutrients.carb !== null ? prod.nutrients.carb * factor : null;
    per100.sugar = prod.nutrients.sugar !== null ? prod.nutrients.sugar * factor : null;
    per100.fiber = prod.nutrients.fiber !== null ? prod.nutrients.fiber * factor : null;
    per100.salt = prod.nutrients.salt !== null ? prod.nutrients.salt * factor : null;
    per100.saturatedFat =
      prod.nutrients.saturatedFat !== null ? prod.nutrients.saturatedFat * factor : null;

    const newItem = recalculateMealItem({
      id: generateId("item"),
      name: prod.productName,
      itemKind: "product",
      cookingState: "ready_to_eat",
      baseWeightG: weightG,
      portionMultiplier: 1,
      consumedRatio: 1,
      effectiveWeightG: weightG,
      productMasterId: prod.id,
      nutritionSourcePriority: 2,
      nutritionSourceLabel: `${prod.storeChain || prod.brandOrMaker || "メーカー"}公式情報`,
      isEstimated: false,
      nutrientsPer100g: per100,
      nutrients: createEmptyNutrients(),
      estimatedCostJpy: prod.priceTaxIncludedJpy ?? null,
      costSource: prod.priceTaxIncludedJpy ? "official" : "unknown",
      sourceUrl: prod.sourceUrl,
    });

    setItems((prev) => [...prev, newItem]);
    if (!title) setTitle(prod.productName);
    if (prod.storeChain && !storeName) setStoreName(prod.storeChain);
    setCostCategory(
      prod.storeChain && ["セブン", "ファミ", "ローソン", "ミニストップ"].some((s) => prod.storeChain?.includes(s))
        ? "convenience_store"
        : "dining_out"
    );
    if (prod.priceTaxIncludedJpy && !actualPaidText) {
      setActualPaidText(String(prod.priceTaxIncludedJpy));
      setCostSource("official");
    }
    setInfoMsg(`「${prod.productName}」を公式栄養データで追加しました。`);
  };

  // 日本食品標準成分表マスタから食材追加（まとめ作り分割数があれば自動反映）
  const addFoodFromMaster = (foodCode: string, customBaseWeightG?: number) => {
    const f = JAPAN_FOOD_MASTER.find((x) => x.foodCode === foodCode);
    if (!f) return;
    const baseWeightG = customBaseWeightG ?? f.defaultServingG;
    const costInfo = calculateHomeCookingItemCost({
      ingredientName: f.name,
      usedWeightG: baseWeightG,
      userPrices: state.ingredientPrices,
    });
    const mult = batchServings > 1 ? 1 / batchServings : 1;
    const next = recalculateMealItem({
      id: generateId("item"),
      name: f.name,
      itemKind: "ingredient",
      cookingState: f.state,
      baseWeightG,
      portionMultiplier: mult,
      consumedRatio: 1,
      effectiveWeightG: baseWeightG * mult,
      foodMasterCode: f.foodCode,
      nutritionSourcePriority: 4,
      nutritionSourceLabel: f.sourceName,
      isEstimated: false,
      nutrientsPer100g: { ...f.nutrientsPer100g },
      nutrients: createEmptyNutrients(),
      estimatedCostJpy: costInfo.costJpy,
      costSource: costInfo.source,
    });
    setItems((prev) => [...prev, next]);
    if (!title) setTitle(f.name);
  };

  // まとめ作り分割数（例：4食分→1/4試算）を変更し全食材の倍率を一括再計算
  const handleChangeBatchServings = (nextServings: number) => {
    const clamped = Math.max(1, Math.min(20, Math.round(nextServings)));
    setBatchServings(clamped);
    setItems((prev) => applyBatchServingsToItems(prev, clamped).perServingItems);
    if (clamped > 1) {
      setCostCategory("home_cooking");
      if (!storeName) setStoreName("自炊");
    }
  };

  // 自宅の定番「4食分の鍋ベース」をセット（自分の具材に自由に編集可能）
  const handleLoadNabeTemplate = () => {
    const templateSpecs: Array<{ code: string; weightG: number }> = [
      { code: "11220", weightG: 600 }, // 鶏むね肉 600g
      { code: "06224", weightG: 400 }, // 白菜 400g
      { code: "04032", weightG: 300 }, // 木綿豆腐 300g
      { code: "06205", weightG: 100 }, // 長ねぎ 100g
      { code: "08003", weightG: 100 }, // えのき・しめじ 100g
      { code: "17080", weightG: 750 }, // 鍋つゆストレート 1袋750g
    ];
    const built = templateSpecs
      .map((spec, idx) => {
        const f = JAPAN_FOOD_MASTER.find((x) => x.foodCode === spec.code);
        if (!f) return null;
        const costInfo = calculateHomeCookingItemCost({
          ingredientName: f.name,
          usedWeightG: spec.weightG,
          userPrices: state.ingredientPrices,
        });
        return recalculateMealItem({
          id: generateId(`nabe-${idx}`),
          name: f.name,
          itemKind: "ingredient",
          cookingState: f.state,
          baseWeightG: spec.weightG,
          portionMultiplier: 0.25,
          consumedRatio: 1,
          effectiveWeightG: spec.weightG * 0.25,
          foodMasterCode: f.foodCode,
          nutritionSourcePriority: 4,
          nutritionSourceLabel: f.sourceName,
          isEstimated: false,
          nutrientsPer100g: { ...f.nutrientsPer100g },
          nutrients: createEmptyNutrients(),
          estimatedCostJpy: costInfo.costJpy,
          costSource: costInfo.source,
        });
      })
      .filter((x): x is MealItemRecord => x !== null);

    setBatchServings(4);
    setItems(built);
    setTitle("自宅の定番鍋（1/4食分）");
    setStoreName("自炊");
    setCostCategory("home_cooking");
    setSaveAsFavorite(true);
    setInfoMsg(
      "「4食分の鍋ベース（1食あたり1/4自動試算）」をセットしました。ご自宅の具材・量に調整して「お気に入りに登録」のまま保存すると、次回から1タップで自動入力できます。"
    );
  };

  // お気に入りからフォームへ自動入力（写真・手入力不要）
  const applyFavoriteToForm = (fav: FavoriteMealRecord) => {
    const servings = fav.batchServings ?? 1;
    setBatchServings(servings);
    setBatchTotalCostText(
      fav.batchTotalCostJpy !== null && fav.batchTotalCostJpy !== undefined
        ? String(fav.batchTotalCostJpy)
        : ""
    );
    setRecordBatchExpenseNow(false);
    setTitle(fav.name);
    setStoreName(fav.storeName || (fav.costCategory === "home_cooking" ? "自炊" : ""));
    setCostCategory(fav.costCategory);
    setItems(
      fav.itemsSnapshot.map((it) =>
        recalculateMealItem({ ...it, id: generateId("item") })
      )
    );
    if (servings > 1) {
      setActualPaidText("");
      setCostSource("history");
    } else if (fav.estimatedCostJpy !== null) {
      setActualPaidText(String(fav.estimatedCostJpy));
      setCostSource("history");
    }
    setInfoMsg(
      `お気に入り「${fav.name}」の数値${
        servings > 1 ? `（${servings}食分の1/${servings}試算）` : ""
      }を自動入力しました。内容を確認してそのまま保存できます。`
    );
  };

  // お気に入りから写真・入力なしでそのまま1タップ即記録
  const handleQuickRecordFavorite = async (fav: FavoriteMealRecord) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const nowIso = `${mealDate}T${mealTime}:00+09:00`;
      const meal = buildMealRecordFromFavorite({
        favorite: fav,
        userId: state.profile.id,
        mealDate,
        eatenAtIso: nowIso,
        mealType,
        newMealId: generateId("meal"),
      });
      await addMeal(meal, meal.actualPaidJpy !== null);
      await addFavoriteMeal({ ...fav, usageCount: fav.usageCount + 1 });
      router.push("/");
    } finally {
      setSubmitting(false);
    }
  };

  // クイック修正操作（分量倍率・食べ残し・汁残し・ドレッシングなし・任意重量）
  const updateItem = (id: string, patch: Partial<MealItemRecord>) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? recalculateMealItem({ ...it, ...patch }) : it))
    );
  };

  const applyGlobalLeftover = (ratio: number) => {
    // 食べ残し調整：栄養量のみ変化し、実支払金額(actualPaidText)は絶対に変更しない
    setItems((prev) =>
      prev.map((it) => recalculateMealItem({ ...it, consumedRatio: ratio }))
    );
  };

  const removeSoupOrDressing = (kind: "soup" | "dressing") => {
    setItems((prev) =>
      prev.map((it) => {
        if (
          kind === "soup" &&
          (it.name.includes("汁") || it.name.includes("スープ") || it.name.includes("ラーメン"))
        ) {
          return recalculateMealItem({ ...it, consumedRatio: 0.4 });
        }
        if (
          kind === "dressing" &&
          (it.name.includes("ドレッシング") || it.name.includes("マヨネーズ") || it.name.includes("ソース"))
        ) {
          return recalculateMealItem({ ...it, consumedRatio: 0 });
        }
        return it;
      })
    );
  };

  // 正式な食事記録として保存（重複実行防止付き）
  const handleSaveMeal = async () => {
    if (submitting) return;
    if (items.length === 0) {
      setErrorMsg("最低1つ以上の料理・食材を追加してから保存してください。");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const mealId = generateId("meal");
      const nowIso = new Date().toISOString();
      const eatenAt = `${mealDate}T${mealTime}:00+09:00`;
      const actualPaidJpy =
        actualPaidText.trim() !== "" && !Number.isNaN(Number(actualPaidText))
          ? Math.max(0, Math.round(Number(actualPaidText)))
          : null;

      // 自炊・まとめ作りの場合は消費原価のみを計上し、実支払の二重計上を防ぐ
      const isActualPaidMeal =
        batchServings <= 1 &&
        actualPaidJpy !== null &&
        (costCategory !== "home_cooking" || costSource === "manual" || costSource === "receipt");

      const finalCostSource: PriceSource =
        batchServings > 1
          ? batchTotalCostText.trim() !== ""
            ? "manual"
            : "unit_estimate"
          : actualPaidText.trim() !== "" && costSource === "unknown"
          ? "manual"
          : costSource;

      const avgConsumed =
        items.reduce((a, b) => a + b.consumedRatio, 0) / Math.max(1, items.length);

      const batchNotePrefix =
        batchServings > 1 ? `【${batchServings}食分まとめ作りの1/${batchServings}食分】` : "";
      const combinedNotes = [batchNotePrefix, notes.trim()].filter(Boolean).join(" ");

      const newMeal: MealRecord = {
        id: mealId,
        userId: state.profile.id,
        eatenAt,
        mealDate,
        mealType,
        title: title.trim() || items[0].name,
        storeName: storeName.trim() || (costCategory === "home_cooking" ? "自炊" : ""),
        costCategory,
        items,
        images: photos.map((p, idx) => ({
          id: p.id,
          storagePath: `${state.profile.id}/${mealId}/${idx}.jpg`,
          previewUrl: p.dataUrl,
          imageSha256: p.sha256,
          imageKind: p.kind,
          isDuplicateAngle: photoRelation === "same_dish" && idx > 0,
          capturedAt: p.capturedAtIso ?? undefined,
        })),
        totals: draftTotals,
        isConfirmed: true,
        hasEstimatedValues: items.some((i) => i.isEstimated),
        consumptionRatio: Math.round(avgConsumed * 100) / 100,
        actualPaidJpy: isActualPaidMeal ? actualPaidJpy : null,
        consumedCostJpy: estimatedConsumedCostJpy,
        costSource: finalCostSource,
        notes: combinedNotes,
        isFavorite: saveAsFavorite,
        batchServings: batchServings > 1 ? batchServings : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await addMeal(newMeal, isActualPaidMeal);

      // まとめ作り（鍋等）の材料費を今回まとめて実支出として登録したい場合（1回のみ計上・二重計上防止）
      if (
        batchServings > 1 &&
        recordBatchExpenseNow &&
        batchTotalCostText.trim() !== "" &&
        !Number.isNaN(Number(batchTotalCostText))
      ) {
        const totalBatchJpy = Math.max(0, Math.round(Number(batchTotalCostText)));
        await addExpense({
          id: generateId("exp"),
          userId: state.profile.id,
          spentDate: mealDate,
          category: "supermarket",
          storeName: storeName.trim() || "自炊まとめ買い",
          description: `${newMeal.title}（${batchServings}食分の材料まとめ買い）`,
          amountJpy: totalBatchJpy,
          priceSource: "manual",
          isBulkGrocery: true,
          estimatedServings: batchServings,
          memo: `1食あたり消費原価 約${Math.round(totalBatchJpy / batchServings)}円`,
          createdAt: nowIso,
        });
      }

      if (saveAsFavorite) {
        const batchTotalCostJpy =
          batchServings > 1 && batchTotalCostText.trim() !== "" && !Number.isNaN(Number(batchTotalCostText))
            ? Math.max(0, Math.round(Number(batchTotalCostText)))
            : null;
        await addFavoriteMeal({
          id: generateId("fav"),
          name: newMeal.title,
          defaultMealType: mealType,
          storeName: newMeal.storeName,
          costCategory,
          batchServings: batchServings > 1 ? batchServings : undefined,
          batchTotalCostJpy,
          itemsSnapshot: items,
          totalCaloriesKcal: draftTotals.officialCalories ?? draftTotals.pfcCalories,
          totalProteinG: draftTotals.protein,
          totalFatG: draftTotals.fat,
          totalCarbG: draftTotals.carb,
          totalFiberG: draftTotals.fiber,
          totalSaltG: draftTotals.salt,
          estimatedCostJpy: estimatedConsumedCostJpy,
          usageCount: 1,
        });
      }

      // レシートのみで食材がないケースへの支出登録もサポート済み
      router.push("/");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredFoods = useMemo(() => {
    const q = foodSearch.trim().toLowerCase();
    if (!q) return JAPAN_FOOD_MASTER.slice(0, 10);
    return JAPAN_FOOD_MASTER.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q)) ||
        f.category.includes(q)
    ).slice(0, 12);
  }, [foodSearch]);

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl font-bold">食事を記録する</h1>
        <p className="text-xs text-muted-foreground">
          お気に入り1タップ自動入力、鍋・作り置き（4食分→1/4試算）、写真AI解析、食品成分表から最短操作で登録できます
        </p>
      </div>

      {/* お気に入りクイックバー（登録済みなら写真・入力なしで即自動入力＆1タップ記録） */}
      {state.favorites.length > 0 && (
        <Card className="border-primary/35 bg-accent/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
              お気に入りから自動入力・1タップ記録（写真・手入力不要）
            </CardTitle>
            <CardDescription>
              よく食べる自宅の鍋や定番メニューを選ぶだけで、1食分の栄養・PFC・原価が自動反映されます
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {state.favorites.map((fav) => (
              <div
                key={fav.id}
                className="rounded-xl border bg-card p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-sm">{fav.name}</span>
                    {fav.batchServings && fav.batchServings > 1 && (
                      <Badge variant="default">
                        {fav.batchServings}食分作り → 1/{fav.batchServings}食分
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {Math.round(fav.totalCaloriesKcal ?? 0)} kcal ／ P{" "}
                    {formatOneDecimal(fav.totalProteinG)}g・F {formatOneDecimal(fav.totalFatG)}g・C{" "}
                    {formatOneDecimal(fav.totalCarbG)}g ／ 1食原価 {formatYen(fav.estimatedCostJpy)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applyFavoriteToForm(fav)}
                  >
                    自動入力して確認
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={submitting}
                    onClick={() => handleQuickRecordFavorite(fav)}
                  >
                    <Zap className="h-3.5 w-3.5" /> 1タップで記録
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 px-2"
                    aria-label={`${fav.name}をお気に入りから削除`}
                    onClick={() => {
                      deleteFavoriteMeal(fav.id);
                      setInfoMsg(`「${fav.name}」をお気に入りから削除しました。`);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 削除
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 登録方法切替タブ */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: "photo", label: "写真 / 成分表示 / レシート", icon: Camera },
          { id: "text", label: "テキスト入力", icon: Sparkles },
          { id: "product", label: "市販商品・バーコード検索", icon: Barcode },
          { id: "favorites", label: "お気に入り", icon: Star },
          { id: "past", label: "過去の食事から再登録", icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setInputMode(tab.id as InputMode)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium border transition ${
                inputMode === tab.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground hover:bg-secondary/60"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* エラー・インフォ */}
      {errorMsg && (
        <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {infoMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{infoMsg}</span>
        </div>
      )}

      {/* 1. 写真アップロードエリア */}
      {inputMode === "photo" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>写真撮影・アップロード（複数枚・HEIC/JPEG/PNG/WebP対応）</CardTitle>
            <CardDescription>
              アップロード前に自動圧縮し、GPS位置情報などのEXIFメタデータを完全に削除します
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files, "meal")}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files, "meal")}
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera className="h-4 w-4" /> カメラ撮影
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={() => galleryInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" /> 写真を選ぶ
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="w-full text-xs"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = "image/*";
                  input.onchange = () => handleFilesSelected(input.files, "nutrition_label");
                  input.click();
                }}
              >
                栄養成分表示を撮影
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="w-full text-xs"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = "image/*";
                  input.onchange = () => handleFilesSelected(input.files, "receipt");
                  input.click();
                }}
              >
                <Receipt className="h-4 w-4" /> レシート撮影
              </Button>
            </div>

            {photos.length > 0 && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {photos.map((p) => (
                    <div key={p.id} className="relative rounded-xl border overflow-hidden bg-secondary">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.dataUrl} alt="アップロード写真" className="h-28 w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                        className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/65 text-white flex items-center justify-center"
                        aria-label="写真を削除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <div className="p-1.5 bg-card">
                        <Select
                          className="h-7 text-[11px] px-1.5"
                          value={p.kind}
                          onChange={(e) =>
                            setPhotos((prev) =>
                              prev.map((x) =>
                                x.id === p.id
                                  ? { ...x, kind: e.target.value as StagedPhoto["kind"] }
                                  : x
                              )
                            )
                          }
                        >
                          <option value="meal">食事写真</option>
                          <option value="package">商品パッケージ</option>
                          <option value="nutrition_label">栄養成分表示</option>
                          <option value="receipt">レシート</option>
                          <option value="barcode">バーコード</option>
                        </Select>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 複数写真時の二重計上防止設定 */}
                {photos.length >= 2 && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 dark:bg-blue-950/30 p-3 space-y-1.5">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <CopyCheck className="h-4 w-4 text-blue-600" />
                      複数枚の写真の関係（二重計上防止）
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { v: "same_dish", label: "同じ料理の別角度（重複計上しない）" },
                        { v: "separate_dishes", label: "別々の料理・商品" },
                        { v: "auto", label: "AIに自動判定させる" },
                      ].map((opt) => (
                        <button
                          key={opt.v}
                          type="button"
                          onClick={() => setPhotoRelation(opt.v as typeof photoRelation)}
                          className={`rounded-lg px-2.5 py-1 text-xs border ${
                            photoRelation === opt.v
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-card text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label>補足メモ（任意：店舗名や「ご飯少なめ」など）</Label>
              <Input
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="例：セブン-イレブンの鮭おにぎり、汁は半分残した"
              />
            </div>

            {/* AI画像送信前のプライバシー説明・同意 */}
            <label className="flex items-start gap-2 rounded-xl bg-secondary/50 p-2.5 text-[11px] text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={state.profile.aiImageConsentAccepted}
                onChange={(e) => updateProfile({ aiImageConsentAccepted: e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-primary"
              />
              <span>
                <strong className="text-foreground inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" /> AI送信前の確認：
                </strong>
                EXIF情報を削除した食事画像のみを栄養解析目的で外部AI（Gemini API）へ送信することに同意します（レシートの決済カード番号等は除外されます）。
              </span>
            </label>

            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={analyzing || (photos.length === 0 && !textInput.trim())}
              onClick={handleRunAiAnalysis}
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {analysisStepMsg || "AIが食事を解析中..."}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> AIで料理・栄養・食費を解析する
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* 2. テキスト登録 */}
      {inputMode === "text" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>テキストから登録</CardTitle>
            <CardDescription>
              「白米 180g、唐揚げ 150g、キャベツ 50g、味噌汁 150g」のように入力すると自動計算します
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="例：白米 150g、焼鮭 80g、納豆 45g、ブロッコリー 80g"
            />
            <Button
              type="button"
              disabled={analyzing || !textInput.trim()}
              onClick={handleRunAiAnalysis}
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> 解析中...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> 食材と栄養を自動抽出する
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* 3. 市販商品・コンビニ・バーコード検索 */}
      {inputMode === "product" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>市販商品・コンビニ・飲食チェーン公式検索</CardTitle>
            <CardDescription>
              公式サイトを優先検索しキャッシュ保存します。一致しない場合に架空の商品やURLは生成しません。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                className="sm:col-span-2"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="例：セブンイレブン サラダチキン プレーン / 吉野家 牛丼並"
              />
              <Input
                value={janCode}
                onChange={(e) => setJanCode(e.target.value)}
                placeholder="JANコード（13桁任意）"
              />
            </div>
            <Button type="button" onClick={handleProductSearch} disabled={searchingProduct}>
              {searchingProduct ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> 公式情報を検索中...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" /> 商品情報を検索（最大3候補）
                </>
              )}
            </Button>

            {productSearchNote && (
              <p className="text-xs text-muted-foreground bg-secondary/60 rounded-xl p-2.5">
                {productSearchNote}
              </p>
            )}

            {productCandidates.length > 0 && (
              <div className="space-y-2">
                {productCandidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm">{cand.productName}</span>
                        <Badge variant="default">一致度 {Math.round(cand.matchConfidence * 100)}%</Badge>
                        {cand.storeChain && <Badge variant="secondary">{cand.storeChain}</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {cand.nutrients.officialCalories ?? "—"}kcal ／ P {cand.nutrients.protein ?? "—"}g
                        ・F {cand.nutrients.fat ?? "—"}g・C {cand.nutrients.carb ?? "—"}g・塩分{" "}
                        {cand.nutrients.salt ?? "—"}g ／ 価格{" "}
                        {formatYen(cand.priceTaxIncludedJpy)}
                      </div>
                      {cand.sourceUrl && (
                        <a
                          href={cand.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        >
                          公式情報元を開く <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <Button type="button" size="sm" onClick={() => applyProductCandidate(cand)}>
                      この商品を追加
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 4. お気に入りから1タップ登録 */}
      {inputMode === "favorites" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>お気に入りメニューから自動入力・即記録</CardTitle>
            <CardDescription>
              写真撮影や数値入力を省略し、登録済みの1食分（鍋1/4食分など）をそのまま反映できます
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {state.favorites.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center space-y-2.5">
                <p className="text-xs text-muted-foreground">
                  お気に入りはまだ登録されていません。下の「鍋・作り置き（4食分→1/4試算）」で自宅の定番メニューを作成し、「お気に入りに登録」にチェックして保存すると次回から1タップで記録できます。
                </p>
                <Button type="button" size="sm" onClick={handleLoadNabeTemplate}>
                  <UtensilsCrossed className="h-3.5 w-3.5" /> 自宅の鍋ベース（4食分→1/4試算）を作ってみる
                </Button>
              </div>
            ) : (
              state.favorites.map((fav) => (
                <div
                  key={fav.id}
                  className="rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-sm">{fav.name}</span>
                      {fav.batchServings && fav.batchServings > 1 && (
                        <Badge variant="default">
                          {fav.batchServings}食分 → 1/{fav.batchServings}食分
                        </Badge>
                      )}
                      <Badge variant="secondary">利用 {fav.usageCount}回</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {Math.round(fav.totalCaloriesKcal ?? 0)}kcal ／ P{" "}
                      {formatOneDecimal(fav.totalProteinG)}g・F {formatOneDecimal(fav.totalFatG)}g・C{" "}
                      {formatOneDecimal(fav.totalCarbG)}g ／ 1食原価 {formatYen(fav.estimatedCostJpy)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => applyFavoriteToForm(fav)}
                    >
                      自動入力して確認
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting}
                      onClick={() => handleQuickRecordFavorite(fav)}
                    >
                      <Zap className="h-3.5 w-3.5" /> 1タップで記録
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30 px-2"
                      aria-label="お気に入りを削除"
                      onClick={() => {
                        deleteFavoriteMeal(fav.id);
                        setInfoMsg(`「${fav.name}」をお気に入りから削除しました。`);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> 削除
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* 5. 過去の食事から再登録 */}
      {inputMode === "past" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>過去の食事から再登録</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {state.meals.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                過去の食事記録がまだありません。
              </p>
            ) : (
              state.meals.slice(0, 8).map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-sm">{m.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {m.mealDate} ／{" "}
                      {Math.round(m.totals.officialCalories ?? m.totals.pfcCalories ?? 0)}kcal ／{" "}
                      {formatYen(m.actualPaidJpy ?? m.consumedCostJpy)}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTitle(m.title);
                      setStoreName(m.storeName);
                      setCostCategory(m.costCategory);
                      setItems(m.items.map((it) => ({ ...it, id: generateId("item") })));
                      const c = m.actualPaidJpy ?? m.consumedCostJpy;
                      if (c !== null) {
                        setActualPaidText(String(c));
                        setCostSource("history");
                      }
                      setInfoMsg(`過去の記録「${m.title}」を読み込みました。`);
                    }}
                  >
                    再利用
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* 確認質問（精度への影響が大きい場合のみ最大3件） */}
      {followUpQuestions.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/60 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">精度向上のための確認質問（省略してそのまま保存可）</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {followUpQuestions.map((q, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="text-xs font-semibold">{q.question}</div>
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => (
                    <Button
                      key={opt}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const gramMatch = opt.match(/(\d+)\s*g/);
                        if (gramMatch && q.targetItemName) {
                          const g = Number(gramMatch[1]);
                          setItems((prev) =>
                            prev.map((it) =>
                              it.name.includes(q.targetItemName!)
                                ? recalculateMealItem({ ...it, baseWeightG: g, portionMultiplier: 1 })
                                : it
                            )
                          );
                        }
                        setNotes((prev) => (prev ? `${prev} / ${q.question}:${opt}` : `${q.question}:${opt}`));
                      }}
                    >
                      {opt}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 食材一覧・クイック修正・食品成分表からの追加 */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>料理・食材の確認と修正（リアルタイム再計算）</CardTitle>
              <CardDescription>
                {aiReasoning
                  ? `AI推定根拠（確からしさ ${Math.round((aiConfidence ?? 0.75) * 100)}%）：${aiReasoning}`
                  : "日本食品標準成分表から食材を追加・編集できます"}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* まとめ作り・鍋の分割設定（1回でN食分作って 1/N を自動試算） */}
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                  <UtensilsCrossed className="h-4 w-4 text-primary" />
                  まとめ作り・鍋の分割試算（1回で複数食分作って分けて食べる場合）
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  鍋全体に入れた食材量と材料費をそのまま入力し「何食分に分けるか」を選ぶと、1食あたり（例：4分の1）の栄養・PFC・原価を自動試算します。
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleLoadNabeTemplate}
              >
                <Plus className="h-3.5 w-3.5" /> 自宅の鍋ベース(4食分)をセット
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium mr-1">何食分に分けるか：</span>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => handleChangeBatchServings(n)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition ${
                    batchServings === n
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-foreground hover:bg-secondary/60"
                  }`}
                >
                  {n === 1 ? "通常 (1食分)" : `${n}食分 (1/${n}試算)`}
                </button>
              ))}
              <div className="flex items-center gap-1 ml-1">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  className="h-7 w-16 text-xs"
                  value={batchServings}
                  onChange={(e) => handleChangeBatchServings(Number(e.target.value) || 1)}
                  aria-label="任意の分割食数"
                />
                <span className="text-xs text-muted-foreground">食分</span>
              </div>
            </div>

            {batchServings > 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-primary/15 text-xs">
                <div className="space-y-1">
                  <Label>
                    まとめ作り全体の材料費（円・任意 ／ 1食あたり{" "}
                    <strong className="text-primary">{formatYen(estimatedConsumedCostJpy)}</strong>）
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs"
                    value={batchTotalCostText}
                    onChange={(e) => setBatchTotalCostText(e.target.value)}
                    placeholder="空欄なら食材参考単価から自動試算（例：1200）"
                  />
                </div>
                <label className="flex items-start gap-2 rounded-lg bg-card border p-2 cursor-pointer self-end">
                  <input
                    type="checkbox"
                    checked={recordBatchExpenseNow}
                    onChange={(e) => setRecordBatchExpenseNow(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span className="text-[11px] leading-snug">
                    今回材料をまとめ買いした実支出（全体額）も食費へ1回登録する
                    <span className="block text-muted-foreground">
                      ※2回目以降お気に入りから記録する際は自動オフになり二重計上しません
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* 食事全体の食べ残しクイックボタン */}
          {items.length > 0 && (
            <div className="space-y-1.5">
              <Label>食事全体のクイック調整（食べ残しを変えても実支払金額は変わりません）</Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "完食 (100%)", action: () => applyGlobalLeftover(1) },
                  { label: "4分の3食べた (75%)", action: () => applyGlobalLeftover(0.75) },
                  { label: "半分残した (50%)", action: () => applyGlobalLeftover(0.5) },
                  { label: "汁を残した", action: () => removeSoupOrDressing("soup") },
                  { label: "ドレッシングなし", action: () => removeSoupOrDressing("dressing") },
                ].map((btn) => (
                  <Button
                    key={btn.label}
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={btn.action}
                  >
                    {btn.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* 食材カードリスト */}
          {items.length > 0 && (
            <div className="space-y-2.5">
              {items.map((item) => {
                const cal = item.nutrients.officialCalories ?? item.nutrients.pfcCalories;
                return (
                  <div key={item.id} className="rounded-xl border p-3 space-y-2.5 bg-background/60">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Input
                            className="h-8 text-sm font-semibold max-w-[240px]"
                            value={item.name}
                            onChange={(e) => updateItem(item.id, { name: e.target.value })}
                          />
                          <Badge variant={item.isEstimated ? "warning" : "success"}>
                            {item.nutritionSourceLabel}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {batchServings > 1 ? (
                            <>
                              全体 {Math.round(item.baseWeightG)}g →{" "}
                              <strong className="text-primary">
                                1食分(1/{batchServings}) {formatOneDecimal(item.effectiveWeightG)}g
                              </strong>{" "}
                              ／{" "}
                            </>
                          ) : (
                            <>実摂取 {Math.round(item.effectiveWeightG)}g ／ </>
                          )}
                          <strong>{cal !== null ? `${Math.round(cal)} kcal` : "未確認"}</strong> ／
                          P {formatOneDecimal(item.nutrients.protein)}g・F{" "}
                          {formatOneDecimal(item.nutrients.fat)}g・C{" "}
                          {formatOneDecimal(item.nutrients.carb)}g・塩分{" "}
                          {formatOneDecimal(item.nutrients.salt)}g
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                        aria-label="食材を削除"
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>

                    {/* 食材別クイック修正ボタン＋任意重量入力 */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {batchServings <= 1 &&
                        [
                          { label: "半分", mult: 0.5 },
                          { label: "少なめ", mult: 0.75 },
                          { label: "普通", mult: 1.0 },
                          { label: "大盛り", mult: 1.35 },
                          { label: "2倍", mult: 2.0 },
                        ].map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() => updateItem(item.id, { portionMultiplier: q.mult })}
                            className={`rounded-lg px-2 py-1 text-[11px] border ${
                              Math.abs(item.portionMultiplier - q.mult) < 0.05
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-card text-muted-foreground"
                            }`}
                          >
                            {q.label}
                          </button>
                        ))}
                      <div className="flex items-center gap-1 ml-auto">
                        <span className="text-[11px] text-muted-foreground">
                          {batchServings > 1 ? `鍋全体の量(${batchServings}食分):` : "任意重量:"}
                        </span>
                        <Input
                          type="number"
                          min={0}
                          className="h-7 w-20 text-xs"
                          value={
                            batchServings > 1
                              ? Math.round(item.baseWeightG)
                              : Math.round(item.baseWeightG * item.portionMultiplier)
                          }
                          onChange={(e) =>
                            updateItem(item.id, {
                              baseWeightG: Math.max(0, Number(e.target.value) || 0),
                              portionMultiplier: batchServings > 1 ? 1 / batchServings : 1,
                            })
                          }
                        />
                        <span className="text-[11px]">g</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 日本食品標準成分表から食材追加 */}
          <div className="rounded-xl border border-dashed p-3 space-y-2">
            <Label>食品成分表から食材を追加（生・炊飯後・調理済み区別）</Label>
            <Input
              value={foodSearch}
              onChange={(e) => setFoodSearch(e.target.value)}
              placeholder="食材名で絞り込み（例：白米、鶏むね肉、唐揚げ、納豆、キャベツ、味噌汁）"
            />
            <div className="flex flex-wrap gap-1.5">
              {filteredFoods.map((f) => (
                <Button
                  key={f.foodCode}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addFoodFromMaster(f.foodCode)}
                >
                  <Plus className="h-3 w-3" /> {f.name} ({f.defaultServingG}g)
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 食事前シミュレーション（食事前 / 今回の食事 / 食事後 / 目標 / 残り + 調整ヒント） */}
      {items.length > 0 && (
        <Card className="border-primary/30">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>食事前シミュレーション（この内容を食べた場合の変化）</CardTitle>
                <CardDescription>
                  分量を変えるとリアルタイムで変化します。保存ボタンを押すまで正式記録には反映されません。
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  openChat({
                    date: mealDate,
                    draftItems: items,
                    draftTitle: title.trim() || items[0]?.name || "入力中の食事",
                    focusNutrientKey:
                      (preMealSim.rows.find(
                        (r) => r.key === "salt" && r.remaining !== null && r.remaining < 0
                      )
                        ? "salt"
                        : preMealSim.rows.find(
                            (r) => r.key === "fat" && r.remaining !== null && r.remaining < 0
                          )
                        ? "fat"
                        : null),
                    initialQuestion:
                      "この入力中の食事を追加した場合、食塩相当量や脂質など上限を超えそうな食材や、不足しそうな栄養素を補う工夫を教えてください。",
                    autoSend: true,
                  })
                }
              >
                <MessageCircleQuestion className="h-3.5 w-3.5" /> この食事をAIに相談
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 text-left font-medium">項目</th>
                    <th className="py-2 text-right font-medium">食事前</th>
                    <th className="py-2 text-right font-medium text-primary">今回</th>
                    <th className="py-2 text-right font-medium">食事後</th>
                    <th className="py-2 text-right font-medium">目標</th>
                    <th className="py-2 text-right font-medium">残り</th>
                  </tr>
                </thead>
                <tbody>
                  {preMealSim.rows.map((r) => {
                    const isOver = r.remaining !== null && r.remaining < 0;
                    const fmt = (v: number | null) =>
                      v === null
                        ? "未確認"
                        : r.unit === "kcal" || r.unit === "円"
                        ? `${Math.round(v)}`
                        : formatOneDecimal(v);
                    return (
                      <tr key={r.key} className="border-b last:border-0">
                        <td className="py-2 font-medium">
                          {r.label} <span className="text-[10px] text-muted-foreground">({r.unit})</span>
                        </td>
                        <td className="py-2 text-right text-muted-foreground">{fmt(r.before)}</td>
                        <td className="py-2 text-right font-semibold text-primary">
                          +{fmt(r.thisMeal)}
                        </td>
                        <td className="py-2 text-right font-bold">{fmt(r.after)}</td>
                        <td className="py-2 text-right text-muted-foreground">{fmt(r.target)}</td>
                        <td
                          className={`py-2 text-right font-semibold ${
                            isOver ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {r.remaining === null
                            ? "—"
                            : isOver
                            ? `超過 ${fmt(-r.remaining)}`
                            : fmt(r.remaining)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-secondary/50 p-3 text-xs space-y-1">
              <div className="font-semibold">
                PFC比率変化：
                {preMealSim.beforePfcRatio.protein !== null
                  ? `P${formatOneDecimal(preMealSim.beforePfcRatio.protein)}% / F${formatOneDecimal(
                      preMealSim.beforePfcRatio.fat
                    )}% / C${formatOneDecimal(preMealSim.beforePfcRatio.carb)}%`
                  : "未算出"}
                {" → "}
                <strong className="text-primary">
                  {preMealSim.afterPfcRatio.protein !== null
                    ? `P${formatOneDecimal(preMealSim.afterPfcRatio.protein)}% / F${formatOneDecimal(
                        preMealSim.afterPfcRatio.fat
                      )}% / C${formatOneDecimal(preMealSim.afterPfcRatio.carb)}%`
                    : "未算出"}
                </strong>
                （目標 P{formatOneDecimal(preMealSim.targetPfcRatio.protein)}% / F
                {formatOneDecimal(preMealSim.targetPfcRatio.fat)}% / C
                {formatOneDecimal(preMealSim.targetPfcRatio.carb)}%）
              </div>
              <div className="pt-1 space-y-0.5 text-muted-foreground">
                {preMealSim.adjustmentTips.map((tip, i) => (
                  <p key={i}>・{tip}</p>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 食事日時・分類・食費・保存エリア */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>食事詳細・食費・保存</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label>料理名・タイトル *</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例：唐揚げ定食"
              />
            </div>
            <div className="space-y-1">
              <Label>食事の分類</Label>
              <Select
                value={mealType}
                onChange={(e) => setMealType(e.target.value as MealType)}
              >
                <option value="breakfast">朝食</option>
                <option value="lunch">昼食</option>
                <option value="dinner">夕食</option>
                <option value="snack">間食</option>
                <option value="late_night">夜食</option>
                <option value="drink">飲み物</option>
                <option value="other">その他</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>食事日時（変更可能）</Label>
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  type="date"
                  value={mealDate}
                  onChange={(e) => setMealDate(e.target.value)}
                />
                <Input
                  type="time"
                  value={mealTime}
                  onChange={(e) => setMealTime(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>食費カテゴリー</Label>
              <Select
                value={costCategory}
                onChange={(e) => setCostCategory(e.target.value as CostCategory)}
              >
                {Object.entries(COST_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>店舗・チェーン名（任意）</Label>
              <Input
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="例：自炊 / セブン-イレブン / 大戸屋"
              />
            </div>
            <div className="space-y-1">
              <Label>
                実支払金額（円・空欄なら未確認 /{" "}
                {PRICE_SOURCE_LABELS[costSource].label}）
              </Label>
              <Input
                type="number"
                min={0}
                value={actualPaidText}
                onChange={(e) => {
                  setActualPaidText(e.target.value);
                  setCostSource(e.target.value === "" ? "unknown" : "manual");
                }}
                placeholder={
                  estimatedConsumedCostJpy !== null
                    ? `推定原価 ${estimatedConsumedCostJpy}円`
                    : "未確認"
                }
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label>メモ（任意）</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="体調や満腹感、味の感想など"
            />
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsFavorite}
              onChange={(e) => setSaveAsFavorite(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>この食事をお気に入りメニューに登録する（次回1タップで再登録可能）</span>
          </label>

          <div className="flex flex-col sm:flex-row gap-2 justify-end pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (actualPaidText && photos.some((p) => p.kind === "receipt")) {
                  addExpense({
                    id: generateId("exp"),
                    userId: state.profile.id,
                    spentDate: mealDate,
                    category: costCategory,
                    storeName: storeName || "スーパー",
                    description: title || "レシート購入品",
                    amountJpy: Number(actualPaidText),
                    priceSource: "receipt",
                    isBulkGrocery: costCategory === "supermarket",
                    estimatedServings: costCategory === "supermarket" ? 5 : 1,
                    memo: notes,
                    createdAt: new Date().toISOString(),
                  });
                  router.push("/expenses");
                } else {
                  router.push("/");
                }
              }}
            >
              {photos.some((p) => p.kind === "receipt") && items.length === 0
                ? "食費（レシート支出）として保存"
                : "キャンセル"}
            </Button>
            <Button
              type="button"
              size="lg"
              disabled={submitting || items.length === 0}
              onClick={handleSaveMeal}
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "登録中..." : "この内容で食事を保存する"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function NewMealPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">読み込み中...</div>}>
      <NewMealInner />
    </Suspense>
  );
}
