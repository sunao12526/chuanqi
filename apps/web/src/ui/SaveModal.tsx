import React, { useRef, useState } from 'react';
import { useStage1Store } from '../bridge/store';

interface SaveModalProps {
  onManualSave: () => Promise<void>;
  onExportSave: () => void;
  onImportSave: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  onResetGame: () => Promise<void>;
}

/**
 * 本地 IndexedDB 存档与容灾管理菜单（3 份滚动快照 + 导入/导出校验）
 */
export const SaveModal: React.FC<SaveModalProps> = ({
  onManualSave,
  onExportSave,
  onImportSave,
  onResetGame,
}) => {
  const setActiveModal = useStage1Store((s) => s.setActiveModal);
  const saveSlots = useStage1Store((s) => s.saveSlots);
  const saveStatusText = useStage1Store((s) => s.saveStatusText);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await onImportSave(text);
    setFeedback({ ok: res.ok, text: res.message });
    e.target.value = '';
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-lg border border-amber-700/70 bg-stone-950/95 p-5 text-xs shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-stone-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-amber-200">本地存档与容灾备份</h2>
            <p className="text-[11px] text-stone-400">
              IndexedDB 三份滚动快照 · 每 60 秒自动静默保存 + 升级/爆极品/换装即时落盘
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal('none')}
            className="rounded border border-stone-700 px-2.5 py-1 text-stone-300 hover:bg-stone-800"
          >
            关闭 [Esc]
          </button>
        </div>

        <div className="mb-3 rounded border border-stone-800 bg-stone-900/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-amber-300">滚动快照槽位（自动防坏档）</span>
            <span className="text-stone-400">{saveStatusText}</span>
          </div>
          {saveSlots.length === 0 ? (
            <div className="text-stone-500">尚无本地存档记录，点击下方立即保存即可创建。</div>
          ) : (
            <div className="space-y-1.5 font-mono">
              {saveSlots.map((slot) => (
                <div
                  key={slot.slotId}
                  className="flex items-center justify-between rounded border border-stone-800 bg-stone-950 px-2.5 py-1.5"
                >
                  <span>
                    槽位 #{slot.slotId + 1}{' '}
                    {slot.isActive && (
                      <span className="ml-1 rounded bg-emerald-900/70 px-1 text-[10px] text-emerald-300">
                        主指针
                      </span>
                    )}
                  </span>
                  <span className="text-stone-300">
                    Lv.{slot.level} · {slot.gold}G · {slot.bagCount}件
                  </span>
                  <span className="text-stone-500">
                    {new Date(slot.savedAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`mb-3 rounded border px-3 py-2 ${
              feedback.ok
                ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-200'
                : 'border-red-700/60 bg-red-950/50 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={async () => {
              await onManualSave();
              setFeedback({ ok: true, text: '已写入最新滚动快照至 IndexedDB。' });
            }}
            className="rounded border border-amber-600/70 bg-amber-950/50 py-2 font-semibold text-amber-200 hover:bg-amber-900/50"
          >
            立即手动保存
          </button>

          <button
            type="button"
            onClick={onExportSave}
            className="rounded border border-sky-700/60 bg-sky-950/40 py-2 font-semibold text-sky-200 hover:bg-sky-900/40"
          >
            导出存档文件 (.json)
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded border border-emerald-700/60 bg-emerald-950/40 py-2 font-semibold text-emerald-200 hover:bg-emerald-900/40"
          >
            导入恢复存档
          </button>

          <button
            type="button"
            onClick={async () => {
              await onResetGame();
              setFeedback({ ok: true, text: '已清空本地存档并重置角色进度。' });
            }}
            className="rounded border border-red-800/70 bg-red-950/40 py-2 font-semibold text-red-300 hover:bg-red-900/40"
          >
            清空存档并重开
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>
    </div>
  );
};
