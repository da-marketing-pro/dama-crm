"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Minus,
  Maximize2,
  Minimize2,
  X,
  Paperclip,
  Link2,
  Image as ImageIcon,
  PenTool,
  Trash2,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  RemoveFormatting,
  Code2,
  Send,
  AlertCircle,
  Loader2,
  File as FileIcon,
} from "lucide-react";

interface SignatureOption {
  id: string;
  name: string;
  htmlContent: string;
  textContent: string | null;
  isDefault: boolean;
}

interface EmailComposeWidgetProps {
  isOpen: boolean;
  initialTo: string;
  contactId?: string | null;
  dealId?: string | null;
  contactName?: string | null;
  onClose: () => void;
  onSent?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function EmailComposeWidget({
  isOpen,
  initialTo,
  contactId,
  dealId,
  contactName,
  onClose,
  onSent,
}: EmailComposeWidgetProps) {
  const [mounted, setMounted] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const [to, setTo] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState("");

  const [showToolbar, setShowToolbar] = useState(true);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [rawHtml, setRawHtml] = useState("");
  const [fontName, setFontName] = useState("Arial");
  const [fontSize, setFontSize] = useState("3");
  const [showAlignMenu, setShowAlignMenu] = useState(false);
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showSigMenu, setShowSigMenu] = useState(false);

  const [signatures, setSignatures] = useState<SignatureOption[]>([]);
  const [selectedSigId, setSelectedSigId] = useState<string>("");
  const [smtpConfigured, setSmtpConfigured] = useState<boolean>(true);
  const [attachments, setAttachments] = useState<File[]>([]);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const sigInitializedRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Initialize form & load signatures when opened
  useEffect(() => {
    if (!isOpen) return;
    setTo(initialTo || "");
    setCc("");
    setBcc("");
    setShowCc(false);
    setShowBcc(false);
    setSubject("");
    setAttachments([]);
    setError(null);
    setIsMinimized(false);
    setIsExpanded(false);
    setIsHtmlMode(false);
    setRawHtml("");
    setShowSigMenu(false);
    setShowAlignMenu(false);
    setShowColorMenu(false);
    sigInitializedRef.current = false;

    if (editorRef.current) {
      editorRef.current.innerHTML = "<p><br></p>";
    }

    fetch("/api/email/signatures", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!data?.success) return;
        const list: SignatureOption[] = data.signatures || [];
        setSignatures(list);
        setSmtpConfigured(Boolean(data.smtpConfigured));

        if (!sigInitializedRef.current) {
          sigInitializedRef.current = true;
          const def = list.find((s) => s.isDefault) || list[0];
          if (def) {
            setSelectedSigId(def.id);
            applySignatureToEditor(def.htmlContent);
          }
        }
      })
      .catch(() => {
        // ignore network hiccup
      });
  }, [isOpen, initialTo]);

  const applySignatureToEditor = (sigHtml: string) => {
    const el = editorRef.current;
    if (!el) return;
    const existingSig = el.querySelector("[data-crm-signature='true']");
    if (existingSig) {
      if (!sigHtml) {
        existingSig.remove();
      } else {
        existingSig.innerHTML = sigHtml;
      }
      return;
    }
    if (!sigHtml) return;
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-crm-signature", "true");
    wrapper.style.marginTop = "20px";
    wrapper.style.color = "#334155";
    wrapper.innerHTML = sigHtml;
    el.appendChild(wrapper);
  };

  const handleSelectSignature = (sig: SignatureOption | null) => {
    setShowSigMenu(false);
    if (!sig) {
      setSelectedSigId("");
      if (isHtmlMode) {
        setRawHtml((prev) => prev.replace(/<div data-crm-signature="true"[\s\S]*?<\/div>/gi, ""));
      } else {
        applySignatureToEditor("");
      }
      return;
    }
    setSelectedSigId(sig.id);
    if (isHtmlMode) {
      const sigBlock = `<div data-crm-signature="true" style="margin-top:20px;">${sig.htmlContent}</div>`;
      setRawHtml((prev) =>
        /data-crm-signature="true"/.test(prev)
          ? prev.replace(/<div data-crm-signature="true"[\s\S]*?<\/div>/gi, sigBlock)
          : `${prev}\n${sigBlock}`
      );
    } else {
      applySignatureToEditor(sig.htmlContent);
    }
  };

  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    try {
      document.execCommand(cmd, false, value);
    } catch {
      // ignore unsupported command
    }
  };

  const handleInsertLink = () => {
    const url = window.prompt("Введите URL ссылки (https://...):");
    if (!url) return;
    const safeUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    exec("createLink", safeUrl);
  };

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setAttachments((prev) => [...prev, ...files]);
    e.target.value = "";
  };

  const handleImageInsert = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isHtmlMode) {
      setAttachments((prev) => [...prev, file]);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          editorRef.current?.focus();
          exec("insertImage", reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  const toggleHtmlMode = () => {
    if (!isHtmlMode) {
      setRawHtml(editorRef.current?.innerHTML || "");
      setIsHtmlMode(true);
    } else {
      setIsHtmlMode(false);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = rawHtml || "<p><br></p>";
        }
      }, 0);
    }
  };

  const handleSend = async () => {
    setError(null);
    if (!to.trim() || !to.includes("@")) {
      setError("Укажите корректный email получателя в поле «Кому»");
      return;
    }

    setSending(true);
    try {
      const bodyHtml = isHtmlMode ? rawHtml : editorRef.current?.innerHTML || "";
      const bodyText = isHtmlMode
        ? ""
        : editorRef.current?.innerText || "";

      const fd = new FormData();
      fd.set("to", to.trim());
      if (cc.trim()) fd.set("cc", cc.trim());
      if (bcc.trim()) fd.set("bcc", bcc.trim());
      fd.set("subject", subject.trim());
      fd.set("bodyHtml", bodyHtml);
      fd.set("bodyText", bodyText);
      if (contactId) fd.set("contactId", contactId);
      if (dealId) fd.set("dealId", dealId);

      for (const file of attachments) {
        fd.append("attachments", file, file.name);
      }

      const res = await fetch("/api/email/send", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();

      if (!res.ok || !data?.success) {
        setError(data?.error || "Не удалось отправить письмо");
        setSending(false);
        return;
      }

      setSending(false);
      onSent?.();
      onClose();
    } catch (err) {
      setSending(false);
      setError(err instanceof Error ? err.message : "Ошибка сети при отправке письма");
    }
  };

  if (!mounted || !isOpen) return null;

  const totalAttachSize = attachments.reduce((sum, f) => sum + f.size, 0);

  const containerClass = isMinimized
    ? "fixed bottom-0 right-4 md:right-6 z-[70] !m-0 w-[300px] max-w-[calc(100vw-2rem)] rounded-t-xl shadow-2xl border border-slate-300 bg-[#F2F6FC] text-slate-900 overflow-hidden"
    : isExpanded
    ? "fixed inset-0 md:inset-6 z-[70] !m-0 md:m-auto md:max-w-[880px] md:max-h-[86vh] md:rounded-2xl shadow-2xl border border-slate-300 bg-white text-slate-900 flex flex-col overflow-hidden"
    : "fixed inset-0 md:inset-auto md:bottom-0 md:right-6 z-[70] !m-0 md:w-[540px] md:max-w-[calc(100vw-2rem)] md:h-[580px] md:max-h-[calc(100vh-2rem)] md:rounded-t-2xl shadow-2xl border border-slate-300 bg-white text-slate-900 flex flex-col overflow-hidden";

  return createPortal(
    <>
      {isExpanded && !isMinimized && (
        <div
          className="fixed inset-0 z-[69] !m-0 bg-slate-900/40 hidden md:block"
          onClick={() => setIsExpanded(false)}
        />
      )}

      <div
        className={containerClass}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Gmail-style Header */}
        <div
          className="px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top,0px))] md:pt-2.5 bg-[#F2F6FC] flex items-center justify-between gap-2 select-none shrink-0 cursor-pointer"
          onClick={() => isMinimized && setIsMinimized(false)}
        >
          <span className="text-sm font-semibold text-[#041E49] truncate">
            {subject.trim() || "Новое сообщение"}
          </span>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized((v) => !v);
              }}
              title={isMinimized ? "Развернуть" : "Свернуть"}
              className="hidden md:flex p-1.5 text-slate-600 hover:bg-slate-200/80 rounded-md cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized(false);
                setIsExpanded((v) => !v);
              }}
              title={isExpanded ? "Уменьшить" : "На весь экран"}
              className="hidden md:flex p-1.5 text-slate-600 hover:bg-slate-200/80 rounded-md cursor-pointer"
            >
              {isExpanded ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              title="Закрыть"
              className="min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 flex items-center justify-center p-1.5 text-slate-600 hover:bg-slate-200/80 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!isMinimized && (
          <>
            {/* SMTP Warning */}
            {!smtpConfigured && (
              <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800 flex items-center justify-between gap-2 shrink-0">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Zoho SMTP не настроен
                </span>
                <Link
                  href="/broadcasts"
                  onClick={onClose}
                  className="font-bold underline shrink-0"
                >
                  Настроить
                </Link>
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="flex-1">{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* To / CC / BCC / Subject */}
            <div className="px-4 divide-y divide-slate-200/80 border-b border-slate-200/80 shrink-0">
              <div className="flex items-center gap-2 py-2">
                <span className="text-xs text-slate-500 shrink-0 w-12">Кому</span>
                <input
                  type="text"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder={contactName ? `${contactName} <email@...>` : "email@company.com"}
                  className="flex-1 min-w-0 text-base md:text-sm text-slate-900 bg-transparent focus:outline-none"
                />
                <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
                  {!showCc && (
                    <button
                      type="button"
                      onClick={() => setShowCc(true)}
                      className="hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Копия
                    </button>
                  )}
                  {!showBcc && (
                    <button
                      type="button"
                      onClick={() => setShowBcc(true)}
                      className="hover:text-slate-900 hover:underline cursor-pointer"
                    >
                      Скрытая копия
                    </button>
                  )}
                </div>
              </div>

              {showCc && (
                <div className="flex items-center gap-2 py-2">
                  <span className="text-xs text-slate-500 shrink-0 w-12">Копия</span>
                  <input
                    type="text"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="colleague@company.com"
                    className="flex-1 min-w-0 text-base md:text-sm text-slate-900 bg-transparent focus:outline-none"
                  />
                </div>
              )}

              {showBcc && (
                <div className="flex items-center gap-2 py-2">
                  <span className="text-xs text-slate-500 shrink-0 w-16">Скрытая</span>
                  <input
                    type="text"
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder="bcc@company.com"
                    className="flex-1 min-w-0 text-base md:text-sm text-slate-900 bg-transparent focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center gap-2 py-2">
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Тема"
                  className="w-full text-base md:text-sm text-slate-900 placeholder:text-slate-500 bg-transparent focus:outline-none"
                />
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col">
              {isHtmlMode ? (
                <textarea
                  value={rawHtml}
                  onChange={(e) => setRawHtml(e.target.value)}
                  placeholder="<p>HTML-код письма...</p>"
                  className="flex-1 min-h-[180px] w-full font-mono text-base md:text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:border-blue-500 resize-none"
                />
              ) : (
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  className="flex-1 min-h-[180px] text-base md:text-sm leading-relaxed text-slate-900 focus:outline-none"
                  style={{ fontFamily: fontName }}
                />
              )}

              {/* Attached files chips */}
              {attachments.length > 0 && (
                <div className="mt-3 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                  {attachments.map((file, idx) => (
                    <div
                      key={`${file.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 bg-[#F0F4F9] border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-800 max-w-full"
                    >
                      <FileIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-medium truncate max-w-[180px]">{file.name}</span>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        ({formatBytes(file.size)})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer ml-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {attachments.length > 1 && (
                    <span className="text-[10px] text-slate-400 self-center ml-1">
                      Всего: {formatBytes(totalAttachSize)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Formatting Toolbar (Gmail rounded pill style) */}
            {showToolbar && !isHtmlMode && (
              <div className="px-3 pb-1 shrink-0 relative">
                <div className="flex items-center gap-0.5 flex-wrap bg-[#F0F4F9] border border-slate-200/70 rounded-full px-2.5 py-1 shadow-sm">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("undo")}
                    title="Отменить"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("redo")}
                    title="Повторить"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>

                  <span className="w-px h-4 bg-slate-300 mx-1" />

                  <select
                    value={fontName}
                    onChange={(e) => {
                      setFontName(e.target.value);
                      exec("fontName", e.target.value);
                    }}
                    title="Шрифт"
                    className="bg-transparent text-xs text-slate-700 font-medium focus:outline-none cursor-pointer max-w-[96px]"
                  >
                    <option value="Arial">Без засечек</option>
                    <option value="Georgia">С засечками</option>
                    <option value="Courier New">Моноширинный</option>
                    <option value="Verdana">Verdana</option>
                  </select>

                  <span className="w-px h-4 bg-slate-300 mx-1" />

                  <select
                    value={fontSize}
                    onChange={(e) => {
                      setFontSize(e.target.value);
                      exec("fontSize", e.target.value);
                    }}
                    title="Размер шрифта"
                    className="bg-transparent text-xs text-slate-700 font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="2">Мал.</option>
                    <option value="3">Обыч.</option>
                    <option value="4">Бол.</option>
                    <option value="5">Огр.</option>
                  </select>

                  <span className="w-px h-4 bg-slate-300 mx-1" />

                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("bold")}
                    title="Жирный"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("italic")}
                    title="Курсив"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("underline")}
                    title="Подчёркнутый"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <Underline className="w-3.5 h-3.5" />
                  </button>

                  {/* Text Color Picker */}
                  <div className="relative">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setShowColorMenu((v) => !v);
                        setShowAlignMenu(false);
                      }}
                      title="Цвет текста"
                      className="px-1.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer border-b-2 border-slate-800 leading-none"
                    >
                      A
                    </button>
                    {showColorMenu && (
                      <div className="absolute bottom-8 left-0 bg-white border border-slate-200 rounded-xl shadow-lg p-2 flex gap-1.5 z-10">
                        {[
                          "#0f172a",
                          "#2563eb",
                          "#dc2626",
                          "#059669",
                          "#d97706",
                          "#64748b",
                        ].map((color) => (
                          <button
                            key={color}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              exec("foreColor", color);
                              setShowColorMenu(false);
                            }}
                            className="w-5 h-5 rounded-full border border-slate-200 cursor-pointer"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="w-px h-4 bg-slate-300 mx-1" />

                  {/* Alignment */}
                  <div className="relative">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setShowAlignMenu((v) => !v);
                        setShowColorMenu(false);
                      }}
                      title="Выравнивание"
                      className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                    </button>
                    {showAlignMenu && (
                      <div className="absolute bottom-8 left-0 bg-white border border-slate-200 rounded-xl shadow-lg p-1 flex gap-1 z-10">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            exec("justifyLeft");
                            setShowAlignMenu(false);
                          }}
                          className="p-1.5 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <AlignLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            exec("justifyCenter");
                            setShowAlignMenu(false);
                          }}
                          className="p-1.5 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <AlignCenter className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            exec("justifyRight");
                            setShowAlignMenu(false);
                          }}
                          className="p-1.5 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <AlignRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("insertOrderedList")}
                    title="Нумерованный список"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("insertUnorderedList")}
                    title="Маркированный список"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("removeFormat")}
                    title="Очистить форматирование"
                    className="p-1.5 text-slate-700 hover:bg-slate-200/80 rounded cursor-pointer"
                  >
                    <RemoveFormatting className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Hidden File Inputs */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileAttach}
              className="hidden"
            />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageInsert}
              className="hidden"
            />

            {/* Bottom Action Bar (Gmail Style) */}
            <div className="px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] flex items-center justify-between gap-2 shrink-0 bg-white relative">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleSend}
                  className="px-5 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-sm font-semibold rounded-full flex items-center gap-2 shadow-sm disabled:opacity-60 cursor-pointer transition-colors"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{sending ? "Отправка..." : "Отправить"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowToolbar((v) => !v)}
                  title="Параметры форматирования"
                  className={`px-2 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
                    showToolbar && !isHtmlMode
                      ? "bg-[#D3E3FD] text-[#041E49]"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Aa
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Прикрепить файлы с компьютера (КП, договор и др.)"
                  className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleInsertLink}
                  title="Вставить ссылку"
                  className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <Link2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  title="Вставить изображение"
                  className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                {/* Signature Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowSigMenu((v) => !v)}
                    title="Выбрать фирменную подпись"
                    className={`p-2 rounded-lg cursor-pointer ${
                      showSigMenu
                        ? "bg-[#D3E3FD] text-[#041E49]"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <PenTool className="w-4 h-4" />
                  </button>
                  {showSigMenu && (
                    <div className="absolute bottom-10 left-0 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-20">
                      <div className="px-3 py-1.5 text-[10px] font-bold uppercase text-slate-400">
                        Фирменная подпись
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectSignature(null)}
                        className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer ${
                          !selectedSigId ? "font-bold text-blue-600" : "text-slate-700"
                        }`}
                      >
                        Без подписи
                      </button>
                      {signatures.map((sig) => (
                        <button
                          key={sig.id}
                          type="button"
                          onClick={() => handleSelectSignature(sig)}
                          className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer truncate ${
                            selectedSigId === sig.id
                              ? "font-bold text-blue-600"
                              : "text-slate-700"
                          }`}
                        >
                          {sig.name}
                          {sig.isDefault ? " ★" : ""}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={toggleHtmlMode}
                  title="Переключить режим HTML-кода"
                  className={`p-2 rounded-lg cursor-pointer ${
                    isHtmlMode
                      ? "bg-purple-100 text-purple-700"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Code2 className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                title="Удалить черновик"
                className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </>,
    document.body
  );
}
