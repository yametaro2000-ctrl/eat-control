"use client";

import React, { useState } from "react";
import { X, Scale } from "lucide-react";
import { Button, Input, Label } from "@/components/ui/primitives";
import { useAppStore } from "@/lib/data/store";
import { toTokyoDateString } from "@/lib/domain/date-utils";
import { generateId } from "@/lib/utils";

export function QuickWeightModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { state, addWeight } = useAppStore();
  const [weightKg, setWeightKg] = useState<string>(String(state.profile.currentWeightKg));
  const [bodyFatPct, setBodyFatPct] = useState<string>(
    state.profile.bodyFatPct !== null ? String(state.profile.bodyFatPct) : ""
  );
  const [muscleMassKg, setMuscleMassKg] = useState<string>("");
  const [waistCm, setWaistCm] = useState<string>("");
  const [measuredDate, setMeasuredDate] = useState<string>(toTokyoDateString());
  const [memo, setMemo] = useState<string>("");

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = Number(weightKg);
    if (!w || w < 20 || w > 300) return;

    await addWeight({
      id: generateId("w"),
      userId: state.profile.id,
      measuredAt: `${measuredDate}T07:30:00+09:00`,
      measuredDate,
      weightKg: w,
      bodyFatPct: bodyFatPct ? Number(bodyFatPct) : null,
      muscleMassKg: muscleMassKg ? Number(muscleMassKg) : null,
      waistCm: waistCm ? Number(waistCm) : null,
      memo,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="体重を記録"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
    >
      <form
        onSubmit={handleSave}
        className="bg-card w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border p-5 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <Scale className="h-5 w-5 text-primary" />
            <span>体重を記録（1タップ登録）</span>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>体重 (kg) *</Label>
            <Input
              type="number"
              step="0.05"
              required
              autoFocus
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>測定日</Label>
            <Input
              type="date"
              value={measuredDate}
              onChange={(e) => setMeasuredDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>体脂肪率 %（任意）</Label>
            <Input
              type="number"
              step="0.1"
              value={bodyFatPct}
              onChange={(e) => setBodyFatPct(e.target.value)}
              placeholder="例：21.5"
            />
          </div>
          <div className="space-y-1">
            <Label>筋肉量 kg（任意）</Label>
            <Input
              type="number"
              step="0.1"
              value={muscleMassKg}
              onChange={(e) => setMuscleMassKg(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>ウエスト cm（任意）</Label>
            <Input
              type="number"
              step="0.1"
              value={waistCm}
              onChange={(e) => setWaistCm(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>メモ</Label>
            <Input
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="例：起床後"
            />
          </div>
        </div>

        <div className="flex gap-2 justify-end pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button type="submit">保存する</Button>
        </div>
      </form>
    </div>
  );
}
