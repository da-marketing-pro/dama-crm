"use client";

import { useState } from "react";
import { EmailSignatureDTO } from "../types";
import {
  deleteEmailSignatureAction,
  saveEmailSignatureAction,
  setDefaultEmailSignatureAction,
} from "../actions";
import {
  Plus,
  PenTool,
  Star,
  Trash2,
  Check,
  Code2,
  FileText,
  X,
  Eye,
} from "lucide-react";

interface SignaturesManagerProps {
  signatures: EmailSignatureDTO[];
  onChanged: () => void;
}

function textToHtmlSignature(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<div style="font-family:Arial,sans-serif;font-size:13px;color:#334155;line-height:1.5;">${escaped.replace(/\n/g, "<br/>")}</div>`;
}

export function SignaturesManager({ signatures, onChanged }: SignaturesManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"text" | "html">("text");
  const [textContent, setTextContent] = useState("");
  const [htmlContent, setHtmlContent] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setEditingId(null);
    setIsCreating(true);
    setName("");
    setMode("text");
    setTextContent("С уважением,\nДенис Бедарев\nDA Marketing");
    setHtmlContent(
      '<div style="font-family:Arial,sans-serif;font-size:13px;color:#334155;line-height:1.5;">С уважением,<br/><strong>Денис Бедарев</strong><br/><span style="color:#64748b;">DA Marketing</span></div>'
    );
    setIsDefault(signatures.length === 0);
    setError(null);
  };

  const openEdit = (sig: EmailSignatureDTO) => {
    setIsCreating(false);
    setEditingId(sig.id);
    setName(sig.name);
    const looksHtml = /<[a-z][\s\S]*>/i.test(sig.htmlContent) && !sig.htmlContent.startsWith("<div style=\"font-family:Arial,sans-serif;font-size:13px;color:#334155;line-height:1.5;\">");
    setMode(looksHtml ? "html" : "text");
    setTextContent(
      sig.textContent ||
        sig.htmlContent
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, "")
          .trim()
    );
    setHtmlContent(sig.htmlContent);
    setIsDefault(sig.isDefault);
    setError(null);
  };

  const closeForm = () => {
    setEditingId(null);
    setIsCreating(false);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const finalHtml = mode === "html" ? htmlContent : textToHtmlSignature(textContent);
    const finalText = mode === "text" ? textContent : undefined;

    const res = await saveEmailSignatureAction({
      id: editingId || undefined,
      name,
      htmlContent: finalHtml,
      textContent: finalText,
      isDefault,
    });

    setSaving(false);
    if (!res.success) {
      setError(res.error || "Ошибка сохранения");
      return;
    }

    closeForm();
    onChanged();
  };

  const handleSetDefault = async (id: string) => {
    await setDefaultEmailSignatureAction(id);
    onChanged();
  };

  const handleDelete = async (id: string, sigName: string) => {
    if (!window.confirm(`Удалить подпись «${sigName}»?`)) return;
    await deleteEmailSignatureAction(id);
    onChanged();
  };

  const showForm = isCreating || Boolean(editingId);
  const previewHtml = mode === "html" ? htmlContent : textToHtmlSignature(textContent);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <PenTool className="w-4 h-4 text-blue-600" />
            Фирменные подписи для писем
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Подпись по умолчанию автоматически подставляется в Gmail-виджет внутри сделок и контактов, а также доступна при создании Email-рассылок.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Добавить подпись
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-blue-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? "Редактирование подписи" : "Новая фирменная подпись"}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Название подписи
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Например: Основная (Денис Бедарев)"
                  required
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMode("text")}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mode === "text"
                      ? "bg-blue-50 border-blue-300 text-blue-700"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Обычный текст
                </button>
                <button
                  type="button"
                  onClick={() => setMode("html")}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mode === "html"
                      ? "bg-blue-50 border-blue-300 text-blue-700"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  HTML-код
                </button>
              </div>

              {mode === "text" ? (
                <textarea
                  rows={5}
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  placeholder={"С уважением,\nДенис Бедарев\nРуководитель DA Marketing"}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none resize-y"
                />
              ) : (
                <textarea
                  rows={7}
                  value={htmlContent}
                  onChange={(e) => setHtmlContent(e.target.value)}
                  placeholder="<div>С уважением, <strong>Денис Бедарев</strong></div>"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 bg-slate-50 focus:border-blue-500 focus:outline-none resize-y"
                />
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Использовать по умолчанию
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-slate-400" />
                Предпросмотр подписи
              </div>
              <div className="min-h-[160px] border border-slate-200 rounded-xl p-4 bg-slate-50/70">
                <div className="text-[11px] text-slate-400 mb-3 pb-2 border-b border-dashed border-slate-200">
                  Текст письма клиента выше...
                </div>
                <div
                  className="prose prose-sm max-w-none text-slate-800"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? "Сохранение..." : "Сохранить подпись"}
            </button>
          </div>
        </form>
      )}

      {/* Signatures List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {signatures.map((sig) => (
          <div
            key={sig.id}
            className={`bg-white border rounded-2xl p-4 flex flex-col gap-3 transition-shadow hover:shadow-sm ${
              sig.isDefault ? "border-blue-300 ring-1 ring-blue-100" : "border-slate-200"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900 truncate">{sig.name}</span>
                  {sig.isDefault && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full">
                      <Star className="w-2.5 h-2.5 fill-blue-600 text-blue-600" />
                      По умолчанию
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!sig.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(sig.id)}
                    title="Сделать основной"
                    className="p-2 text-slate-400 hover:text-amber-500 hover:bg-amber-50 rounded-lg cursor-pointer transition-colors"
                  >
                    <Star className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(sig)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Изменить
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(sig.id, sig.name)}
                  title="Удалить"
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className="flex-1 bg-slate-50 border border-slate-100 rounded-xl p-3 text-xs text-slate-700 overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: sig.htmlContent }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
