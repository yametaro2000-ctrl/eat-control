/**
 * 日本食品標準成分表ベース 栄養データ取り込みスクリプト
 *
 * 使い方:
 *   npm run import:food
 *
 * .env.local から NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を自動読み込みします。
 */

import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { JAPAN_FOOD_MASTER } from "../src/lib/domain/food-master-data";

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadDotEnvLocal();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error(
      "エラー: NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を .env.local に設定してください。"
    );
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false },
  });

  const rows = JAPAN_FOOD_MASTER.map((item) => ({
    food_code: item.foodCode,
    name: item.name,
    category: item.category,
    state: item.state,
    default_serving_g: item.defaultServingG,
    estimated_unit_price_per_100g_jpy: item.estimatedUnitPricePer100gJpy,
    calories_kcal: item.nutrientsPer100g.officialCalories,
    protein_g: item.nutrientsPer100g.protein,
    fat_g: item.nutrientsPer100g.fat,
    carb_g: item.nutrientsPer100g.carb,
    sugar_g: item.nutrientsPer100g.sugar,
    fiber_g: item.nutrientsPer100g.fiber,
    salt_g: item.nutrientsPer100g.salt,
    saturated_fat_g: item.nutrientsPer100g.saturatedFat,
    calcium_mg: item.nutrientsPer100g.calcium,
    iron_mg: item.nutrientsPer100g.iron,
    zinc_mg: item.nutrientsPer100g.zinc,
    magnesium_mg: item.nutrientsPer100g.magnesium,
    potassium_mg: item.nutrientsPer100g.potassium,
    vitamin_a_ug: item.nutrientsPer100g.vitaminA,
    vitamin_b1_mg: item.nutrientsPer100g.vitaminB1,
    vitamin_b2_mg: item.nutrientsPer100g.vitaminB2,
    vitamin_b6_mg: item.nutrientsPer100g.vitaminB6,
    vitamin_b12_ug: item.nutrientsPer100g.vitaminB12,
    vitamin_c_mg: item.nutrientsPer100g.vitaminC,
    vitamin_d_ug: item.nutrientsPer100g.vitaminD,
    vitamin_e_mg: item.nutrientsPer100g.vitaminE,
    folate_ug: item.nutrientsPer100g.folate,
    cholesterol_mg: item.nutrientsPer100g.cholesterol,
    water_g: item.nutrientsPer100g.water,
    alcohol_g: item.nutrientsPer100g.alcohol,
    source_name: item.sourceName,
  }));

  const { error } = await supabase
    .from("food_master")
    .upsert(rows, { onConflict: "food_code" });

  if (error) {
    console.error("food_master インポート失敗:", error.message);
    process.exit(1);
  }

  console.log(`food_master へ ${rows.length} 件の食品データ（鍋定番食材含む）を正常に取り込みました。`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
