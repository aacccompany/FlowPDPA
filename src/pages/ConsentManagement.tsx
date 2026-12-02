import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ExportRowsMenu, type ExportRowCount } from "@/components/admin/ExportRowsMenu";
import { friendlyError } from "@/utils/friendlyError";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import type {
  ConsentField,
  ConsentForm,
  ConsentRecord,
  ConsentUsage,
  DocumentTemplate,
  SavedPolicy,
} from "@/services/api";

const consentStatusLabel: Record<ConsentRecord["status"], string> = {
  active: "ใช้งานอยู่",
  granted: "ใช้งานอยู่",
  rejected: "ปฏิเสธ",
  withdrawn: "ถอนความยินยอม",
};

const DEFAULT_CONSENT_FIELDS = (): ConsentField[] => [
  {
    id: "subject-name",
    type: "text",
    label: "ชื่อของคุณ",
    placeholder: "ชื่อของคุณ (ไม่บังคับ)",
    required: false,
    options: [],
  },
  {
    id: "subject-email",
    type: "email",
    label: "อีเมลของคุณ",
    placeholder: "อีเมลของคุณ",
    required: true,
    options: [],
  },
];

export default function ConsentManagement() {
  const [forms, setForms] = useState<ConsentForm[]>([]);
  const [policies, setPolicies] = useState<SavedPolicy[]>([]);
  const [records, setRecords] = useState<ConsentRecord[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [usage, setUsage] = useState<ConsentUsage>({
    plan: "free",
    limit: 100,
    total: 0,
    visible: 0,
    locked: 0,
    reached: false,
    addons: [],
  });
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [exportDateFrom, setExportDateFrom] = useState("");
  const [exportDateTo, setExportDateTo] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [creating, setCreating] = useState(false);
  const [editingForm, setEditingForm] = useState<ConsentForm | null>(null);
  const [editingRecord, setEditingRecord] = useState<ConsentRecord | null>(null);
  const [recordSaving, setRecordSaving] = useState(false);
  const [recordDraft, setRecordDraft] = useState({
    subjectName: "",
    subjectEmail: "",
    subjectReference: "",
    fieldValues: {} as Record<string, string | boolean>,
  });
  const [createStep, setCreateStep] = useState<"choice" | "editor">("choice");
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [editorOptionsLoaded, setEditorOptionsLoaded] = useState(false);
  const [editorOptionsLoading, setEditorOptionsLoading] = useState(false);
  const editorOptionsPromiseRef = useRef<Promise<void> | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [error, setError] = useState("");
  const [withdrawTarget, setWithdrawTarget] = useState<ConsentRecord | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  useEscapeKey(() => setEditingRecord(null), editingRecord !== null);
  useEscapeKey(() => setCreating(false), creating);
  const [draft, setDraft] = useState({
    policyIds: [] as string[],
    name: "",
    description: "",
    fields: DEFAULT_CONSENT_FIELDS(),
  });
  const sortedRecords = useMemo(() => records.toSorted((left, right) => {
    const result = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return sortDirection === "asc" ? result : -result;
  }), [records, sortDirection]);

  const loadRecords = (page = 1, nextStatus = status, nextSearch = search) =>
    void api.consents
      .listRecords({ page, limit: 10, status: nextStatus, search: nextSearch })
      .then((response) => {
        if (response.success && response.data) {
          setRecords(response.data.records);
          setPagination(response.data.pagination);
          setUsage(response.data.usage);
        } else
          setError(
            response.error?.message || "ไม่สามารถโหลดรายการความยินยอมได้",
          );
      });

  useEffect(() => {
    // These requests are independent. Apply each result as soon as it arrives
    // instead of holding the whole page behind the slowest request.
    void api.consents.listForms().then((response) => {
      if (response.success && response.data) setForms(response.data);
      else setError(response.error?.message || "ไม่สามารถโหลดแบบฟอร์มความยินยอมได้");
    });
    loadRecords(1, "", "");
  }, []);

  const loadEditorOptions = (preferredTemplateId = "") => {
    if (editorOptionsLoaded) return Promise.resolve();
    if (editorOptionsPromiseRef.current) return editorOptionsPromiseRef.current;

    setEditorOptionsLoading(true);
    const request = Promise.all([api.policies.list(), api.templates.list()])
      .then(([policiesResponse, templatesResponse]) => {
        if (policiesResponse.success && policiesResponse.data) {
          setPolicies(policiesResponse.data);
        } else {
          setError(policiesResponse.error?.message || "ไม่สามารถโหลดรายการนโยบายได้");
        }
        if (templatesResponse.success && templatesResponse.data) {
          setTemplates(templatesResponse.data);
          const lastUsed =
            preferredTemplateId ||
            window.localStorage.getItem("flowpdpa:last-consent-template") ||
            "";
          setSelectedTemplateId(
            templatesResponse.data.some((item) => item.id === lastUsed)
              ? lastUsed
              : templatesResponse.data[0]?.id || "",
          );
        }
        setEditorOptionsLoaded(
          Boolean(policiesResponse.success && templatesResponse.success),
        );
      })
      .finally(() => {
        setEditorOptionsLoading(false);
        editorOptionsPromiseRef.current = null;
      });
    editorOptionsPromiseRef.current = request;
    return request;
  };

  useEffect(() => {
    // Warm editor-only data after the page becomes interactive. Opening the
    // modal reuses this same request instead of starting another waterfall.
    const timer = window.setTimeout(() => void loadEditorOptions(), 400);
    return () => window.clearTimeout(timer);
  }, []);

  const create = async () => {
    setError("");
    if (draft.policyIds.length === 0) {
      setError("กรุณาเลือกนโยบายอย่างน้อย 1 ฉบับ");
      return;
    }
    if (!draft.name.trim()) {
      setError("กรุณาระบุชื่อแบบฟอร์ม");
      return;
    }
    const payload = {
      policyIds: draft.policyIds,
      name: draft.name,
      description: draft.description,
      purposes: [],
      fields: draft.fields,
      templateId: selectedTemplateId || undefined,
    };
    const response = editingForm
      ? await api.consents.updateForm(editingForm.id, payload)
      : await api.consents.createForm(payload);
    if (!response.success || !response.data) {
      setError(
        response.error?.message || "ไม่สามารถสร้างแบบฟอร์มความยินยอมได้",
      );
      return;
    }
    setForms((current) =>
      editingForm
        ? current.map((form) =>
            form.id === editingForm.id ? response.data! : form,
          )
        : [response.data!, ...current],
    );
    setCreating(false);
    if (selectedTemplateId)
      window.localStorage.setItem(
        "flowpdpa:last-consent-template",
        selectedTemplateId,
      );
    setDraft({
      policyIds: [],
      name: "",
      description: "",
      fields: DEFAULT_CONSENT_FIELDS(),
    });
    setError("");
    setEditingForm(null);
  };

  const openCreate = () => {
    setEditingForm(null);
    setCreateStep("choice");
    setCreating(true);
    setError("");
    void loadEditorOptions();
  };
  const openEdit = (form: ConsentForm) => {
    setEditingForm(form);
    setSelectedTemplateId(form.templateId || "");
    setDraft({
      policyIds: form.policyIds ?? [form.policyId],
      name: form.name,
      description: form.description || "",
      fields: form.fields || [],
    });
    setCreateStep("editor");
    setCreating(true);
    setError("");
    void loadEditorOptions(form.templateId || "").then(() => {
      if (form.templateId) setSelectedTemplateId(form.templateId);
    });
  };
  const toggleForm = async (form: ConsentForm) => {
    const response = await api.consents.updateForm(form.id, {
      status: form.status === "active" ? "inactive" : "active",
    });
    if (response.success && response.data)
      setForms((current) =>
        current.map((item) => (item.id === form.id ? response.data! : item)),
      );
    else
      setError(friendlyError(response.error, "ไม่สามารถเปลี่ยนสถานะแบบฟอร์มได้"));
  };
  const startBlank = () => {
    setSelectedTemplateId("");
    setDraft({
      policyIds: [],
      name: "",
      description: "",
      fields: DEFAULT_CONSENT_FIELDS(),
    });
    setCreateStep("editor");
  };
  const startFromTemplate = () => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) {
      setError("กรุณาเลือกเทมเพลต");
      return;
    }
    setDraft({
      policyIds: [],
      name: template.title,
      description: template.purpose,
      fields: [...DEFAULT_CONSENT_FIELDS(), ...(template.fields || [])],
    });
    setCreateStep("editor");
  };

  const withdraw = async (record: ConsentRecord) => {
    setWithdrawing(true);
    const response = await api.consents.withdraw(record.id);
    setWithdrawing(false);
    setWithdrawTarget(null);
    if (response.success && response.data)
      setRecords((current) =>
        current.map((item) => (item.id === record.id ? response.data! : item)),
      );
    else setError(friendlyError(response.error, "ไม่สามารถถอนความยินยอมได้"));
  };

  const openRecordEditor = (record: ConsentRecord) => {
    setEditingRecord(record);
    setRecordDraft({
      subjectName: record.subjectName || "",
      subjectEmail: record.subjectEmail || "",
      subjectReference: record.subjectReference || "",
      fieldValues: { ...(record.fieldValues || {}) },
    });
    setError("");
  };

  const saveRecord = async () => {
    if (!editingRecord || recordSaving) return;
    setRecordSaving(true);
    const response = await api.consents.updateRecord(editingRecord.id, recordDraft);
    setRecordSaving(false);
    if (!response.success || !response.data) {
      setError(friendlyError(response.error, "ไม่สามารถแก้ไขข้อมูลลูกค้าได้"));
      return;
    }
    setRecords((current) => current.map((item) =>
      item.id === editingRecord.id ? response.data! : item,
    ));
    setEditingRecord(null);
  };

  const loadConsentExportRows = async (count: ExportRowCount) => {
    const rows: ConsentRecord[] = [];
    let page = 1;
    let total = Number.POSITIVE_INFINITY;
    const wanted = count === "all" ? Number.POSITIVE_INFINITY : count;
    const needsDateScan = Boolean(exportDateFrom || exportDateTo);
    while (rows.length < total && (needsDateScan || rows.length < wanted)) {
      const response = await api.consents.listRecords({
        page,
        limit: 100,
        status,
        search,
      });
      if (!response.success || !response.data) {
        throw new Error(friendlyError(response.error, "ไม่สามารถเตรียมรายการความยินยอมได้"));
      }
      rows.push(...response.data.records);
      total = response.data.pagination.total;
      if (response.data.records.length === 0) break;
      page += 1;
    }
    const filtered = rows
      .filter((row) => {
        const createdDate = row.createdAt.slice(0, 10);
        if (exportDateFrom && createdDate < exportDateFrom) return false;
        if (exportDateTo && createdDate > exportDateTo) return false;
        return true;
      })
      .toSorted((left, right) => {
        const result = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
        return sortDirection === "asc" ? result : -result;
      });
    return filtered.slice(0, count === "all" ? filtered.length : count);
  };

  return (
    <div>
      <ConfirmDialog
        open={withdrawTarget !== null}
        tone="destructive"
        title="ถอนความยินยอมของลูกค้ารายนี้?"
        description={`ระบบจะบันทึกว่า ${withdrawTarget?.subjectName || withdrawTarget?.subjectEmail || "เจ้าของข้อมูล"} ถอนความยินยอมแล้ว การดำเนินการนี้เป็นหลักฐานทางกฎหมายและย้อนกลับไม่ได้`}
        confirmLabel="ถอนความยินยอม"
        loading={withdrawing}
        onConfirm={() => withdrawTarget && void withdraw(withdrawTarget)}
        onCancel={() => setWithdrawTarget(null)}
      />
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-black text-gray-900">จัดการความยินยอม</h1>
          <p className="mt-1 text-sm text-gray-400">
            สร้างแบบฟอร์มตามวัตถุประสงค์ และตรวจสอบหลักฐานจากนโยบายของคุณ
          </p>
        </div>
        <button
          onClick={openCreate}
          className="btn-green flex items-center gap-2 px-4 py-2.5 text-sm"
        >
          <Plus className="h-4 w-4" />
          สร้างแบบฟอร์มความยินยอม
        </button>
      </header>
      {error && !creating && (
        <p className="mb-4 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <section
        className={`mb-5 border px-5 py-4 ${usage.reached ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-emerald-50/60"}`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <p className={`text-sm font-bold ${usage.reached ? "text-amber-900" : "text-emerald-900"}`}>
                {usage.reached
                  ? `Consent Log ถึงขีดจำกัด ${usage.limit} รายการแล้ว`
                  : `ใช้ Consent Log แล้ว ${usage.total} จาก ${usage.limit} รายการ`}
              </p>
              <span className="shrink-0 font-mono text-xs font-bold text-gray-700">
                {Math.min(usage.total, usage.limit)}/{usage.limit}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/80">
              <div
                className={`h-full rounded-full ${usage.reached ? "bg-amber-500" : "bg-emerald-600"}`}
                style={{ width: `${Math.min(100, (usage.total / usage.limit) * 100)}%` }}
              />
            </div>
            <p className={`mt-2 text-xs ${usage.reached ? "text-amber-800" : "text-emerald-800"}`}>
              {usage.locked > 0
                ? `มี ${usage.locked} รายการที่ระบบบันทึกไว้อย่างปลอดภัย แต่ถูกล็อกไม่ให้ดูหรือ Export ตามแพ็กเกจปัจจุบัน`
                : usage.plan === "free"
                  ? `เหลืออีก ${Math.max(0, usage.limit - usage.total)} รายการ · อัปเกรด BUSINESS เพื่อดูได้สูงสุด 500 รายการ`
                  : `เหลืออีก ${Math.max(0, usage.limit - usage.total)} รายการในแพ็กเกจ BUSINESS`}
            </p>
          </div>
          {usage.plan === "free" ? (
            <Link
              to="/dashboard?view=billing"
              className="btn-green shrink-0 px-4 py-2.5 text-center text-xs font-bold"
            >
              {usage.reached ? "อัปเกรดเพื่อปลดล็อก" : "ดูแพ็กเกจ BUSINESS"}
            </Link>
          ) : null}
        </div>
      </section>
      <section className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          { label: "แบบฟอร์ม", value: forms.length },
          { label: "Consent Log ที่บันทึกทั้งหมด", value: usage.total },
          {
            label: "ใช้งานอยู่ในหน้านี้",
            value: records.filter((row) => row.status === "active").length,
          },
        ].map((item) => (
          <div key={item.label} className="border border-gray-100 bg-white p-4">
            <p className="font-mono text-2xl font-semibold text-gray-900">
              {item.value}
            </p>
            <p className="mt-1 text-xs text-gray-500">{item.label}</p>
          </div>
        ))}
      </section>
      <section className="mb-5 border border-gray-100 bg-white">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold">แบบฟอร์มที่ใช้งานอยู่</h2>
        </div>
        {forms.length === 0 ? (
          <p className="p-6 text-center text-xs text-gray-400">
            สร้างแบบฟอร์มเพื่อเพิ่มตัวเลือกความยินยอมในลิงก์นโยบายที่อนุมัติแล้ว
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {forms.map((form) => (
              <div
                key={form.id}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold">{form.name}</p>
                  <p className="text-xs text-gray-400">
                    {(form.policyIds ?? [form.policyId]).length} นโยบาย · เวอร์ชัน{" "}
                    {form.version}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${form.status === "active" ? "text-emerald-700" : "text-gray-400"}`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {form.status === "active" ? "ใช้งานอยู่" : "ปิดใช้งาน"}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(form)}
                    className="border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    แก้ไข / ย้ายนโยบาย
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleForm(form)}
                    className={`border px-3 py-1.5 text-xs font-semibold ${form.status === "active" ? "border-red-200 text-red-700" : "border-emerald-200 text-emerald-700"}`}
                  >
                    {form.status === "active" ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") loadRecords(1, status, search);
            }}
            className="h-9 w-full border border-gray-300 pl-9 pr-3 text-sm"
            placeholder="ค้นหาอีเมล ชื่อ หรือเลขอ้างอิง"
          />
        </div>
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            loadRecords(1, event.target.value, search);
          }}
          className="h-9 border border-gray-300 bg-white px-3 text-sm"
        >
          <option value="">ทุกสถานะ</option>
          <option value="active">ใช้งานอยู่</option>
          <option value="rejected">ปฏิเสธ</option>
          <option value="withdrawn">ถอนความยินยอม</option>
        </select>
        <select
          value={sortDirection}
          onChange={(event) => setSortDirection(event.target.value as "asc" | "desc")}
          className="h-9 border border-gray-300 bg-white px-3 text-sm"
          aria-label="ลำดับการเรียง"
        >
          <option value="desc">ล่าสุดก่อน (DESC)</option>
          <option value="asc">เก่าสุดก่อน (ASC)</option>
        </select>
        <button
          onClick={() => loadRecords(1)}
          className="h-9 border border-gray-300 px-4 text-xs font-semibold"
        >
          ค้นหา
        </button>
        <ExportRowsMenu
          filename="รายการความยินยอม"
          label="ส่งออกรายการความยินยอม"
          total={pagination.total}
          disabled={usage.plan !== "business"}
          title={usage.plan === "business" ? undefined : "การส่งออกใช้ได้เฉพาะแพ็กเกจธุรกิจที่ยังใช้งานอยู่"}
          dateRange={{
            from: exportDateFrom,
            to: exportDateTo,
            onFromChange: setExportDateFrom,
            onToChange: setExportDateTo,
          }}
          loadRows={loadConsentExportRows}
          columns={[
            { header: "ชื่อเจ้าของข้อมูล", value: (row) => row.subjectName || "-" },
            { header: "อีเมล", value: (row) => row.subjectEmail || "-" },
            { header: "เลขอ้างอิง", value: (row) => row.subjectReference || "-" },
            { header: "สถานะ", value: (row) => consentStatusLabel[row.status] },
            { header: "ตัวเลือก", value: (row) => row.choices },
            { header: "วันที่บันทึก", value: (row) => new Date(row.createdAt).toLocaleString("th-TH") },
          ]}
        />
      </div>
      <section className="overflow-hidden border border-gray-100 bg-white">
        <div className="overflow-x-auto">
          <table className="merchant-card-table mct-consent w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-4 py-3">เจ้าของข้อมูล</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3">ตัวเลือก</th>
                <th className="px-4 py-3">วันที่บันทึก</th>
                <th className="px-4 py-3">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sortedRecords.map((record) => (
                <tr key={record.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold">
                      {record.subjectName || "เจ้าของข้อมูล"}
                    </p>
                    <p className="text-gray-400">{record.subjectEmail}</p>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {consentStatusLabel[record.status]}
                  </td>
                  <td className="px-4 py-3">
                    ยอมรับ{" "}
                    {Object.values(record.choices).filter(Boolean).length}/
                    {Object.keys(record.choices).length} รายการ
                  </td>
                  <td className="px-4 py-3 text-gray-400">
                    {new Date(record.createdAt).toLocaleString("th-TH")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      {usage.plan === "business" ? (
                        <button
                          type="button"
                          onClick={() => openRecordEditor(record)}
                          className="text-xs font-semibold text-emerald-700"
                        >
                          แก้ไขข้อมูล
                        </button>
                      ) : (
                        <Link
                          to="/dashboard?view=billing"
                          className="text-xs font-semibold text-gray-400"
                          title="แก้ไขข้อมูลลูกค้าได้เฉพาะ BUSINESS"
                        >
                          แก้ไข · BUSINESS
                        </Link>
                      )}
                      {["active", "granted"].includes(record.status) ? (
                        <button
                          type="button"
                          onClick={() => setWithdrawTarget(record)}
                          className="text-xs font-semibold text-red-700"
                        >
                          ถอนความยินยอม
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="flex items-center justify-between border-t border-gray-100 px-4 py-3">
          <div>
            <p className="text-xs text-gray-400">ดูได้ {pagination.total} รายการ</p>
            {usage.locked > 0 ? (
              <p className="mt-1 text-xs font-semibold text-amber-700">ล็อกไว้ {usage.locked} รายการ</p>
            ) : null}
          </div>
          <div className="flex gap-1">
            <button
              disabled={pagination.page <= 1}
              onClick={() => loadRecords(pagination.page - 1)}
              className="grid h-8 w-8 place-items-center border disabled:opacity-40"
              aria-label="หน้าก่อนหน้า"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="grid h-8 min-w-10 place-items-center text-xs">
              {pagination.page}/{pagination.pages}
            </span>
            <button
              disabled={pagination.page >= pagination.pages}
              onClick={() => loadRecords(pagination.page + 1)}
              className="grid h-8 w-8 place-items-center border disabled:opacity-40"
              aria-label="หน้าถัดไป"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      </section>
      {editingRecord ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
          <section className="max-h-[92vh] w-full max-w-xl overflow-y-auto border border-gray-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">แก้ไขข้อมูลลูกค้า</h2>
                <p className="mt-1 text-xs text-gray-400">ไม่สามารถแก้ไขตัวเลือกการยินยอมได้</p>
              </div>
              <button type="button" onClick={() => setEditingRecord(null)} aria-label="ปิด">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <label className="block text-xs font-semibold text-gray-700">
                ชื่อ
                <input
                  value={recordDraft.subjectName}
                  onChange={(event) => setRecordDraft((current) => ({ ...current, subjectName: event.target.value }))}
                  className="mt-1 h-10 w-full border border-gray-300 px-3 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-gray-700">
                อีเมล
                <input
                  type="email"
                  required
                  value={recordDraft.subjectEmail}
                  onChange={(event) => setRecordDraft((current) => ({ ...current, subjectEmail: event.target.value }))}
                  className="mt-1 h-10 w-full border border-gray-300 px-3 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-gray-700">
                เลขอ้างอิง
                <input
                  value={recordDraft.subjectReference}
                  onChange={(event) => setRecordDraft((current) => ({ ...current, subjectReference: event.target.value }))}
                  className="mt-1 h-10 w-full border border-gray-300 px-3 text-sm"
                />
              </label>
              {(forms.find((form) => form.id === editingRecord.formId)?.fields || []).map((field) => (
                <label key={field.id} className="block text-xs font-semibold text-gray-700">
                  {field.label}
                  {field.type === "checkbox" ? (
                    <input
                      type="checkbox"
                      checked={Boolean(recordDraft.fieldValues[field.id])}
                      onChange={(event) => setRecordDraft((current) => ({
                        ...current,
                        fieldValues: { ...current.fieldValues, [field.id]: event.target.checked },
                      }))}
                      className="ml-3"
                    />
                  ) : field.type === "radio" ? (
                    <span className="mt-2 grid gap-2 font-normal">
                      {field.options.map((option) => (
                        <span key={option} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`record-field-${field.id}`}
                            value={option}
                            checked={recordDraft.fieldValues[field.id] === option}
                            onChange={(event) => setRecordDraft((current) => ({
                              ...current,
                              fieldValues: { ...current.fieldValues, [field.id]: event.target.value },
                            }))}
                          />
                          {option}
                        </span>
                      ))}
                    </span>
                  ) : field.type === "select" ? (
                    <select
                      value={String(recordDraft.fieldValues[field.id] ?? "")}
                      onChange={(event) => setRecordDraft((current) => ({
                        ...current,
                        fieldValues: { ...current.fieldValues, [field.id]: event.target.value },
                      }))}
                      className="mt-1 h-10 w-full border border-gray-300 bg-white px-3 text-sm"
                    >
                      <option value="">เลือก...</option>
                      {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : (
                    <input
                      type={field.type === "email" ? "email" : "text"}
                      value={String(recordDraft.fieldValues[field.id] ?? "")}
                      onChange={(event) => setRecordDraft((current) => ({
                        ...current,
                        fieldValues: { ...current.fieldValues, [field.id]: event.target.value },
                      }))}
                      className="mt-1 h-10 w-full border border-gray-300 px-3 text-sm"
                    />
                  )}
                </label>
              ))}
              <div className="flex justify-end gap-2 border-t pt-4">
                <button type="button" onClick={() => setEditingRecord(null)} className="border border-gray-200 px-4 py-2 text-sm">ยกเลิก</button>
                <button type="button" disabled={recordSaving} onClick={() => void saveRecord()} className="btn-green px-4 py-2 text-sm disabled:opacity-50">
                  {recordSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
      {creating && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
          <section className="max-h-[92vh] w-full max-w-4xl overflow-y-auto border border-gray-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-sm font-semibold">
                {editingForm
                  ? "แก้ไขแบบฟอร์มความยินยอม"
                  : "สร้างแบบฟอร์มความยินยอม"}
              </h2>
              <button
                onClick={() => {
                  setCreating(false);
                  setEditingForm(null);
                }}
                aria-label="ปิด"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && (
              <p className="mx-5 mt-4 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </p>
            )}
            {createStep === "choice" ? (
              <div className="space-y-4 p-5">
                <div>
                  <h3 className="font-bold text-gray-900">
                    ต้องการเริ่มแบบไหน?
                  </h3>
                  <p className="mt-1 text-xs text-gray-500">
                    ระบบเลือกเทมเพลตที่ใช้ล่าสุดไว้ให้โดยอัตโนมัติ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startBlank}
                  className="w-full border border-gray-200 p-4 text-left hover:border-emerald-500 hover:bg-emerald-50"
                >
                  <span className="block text-sm font-bold">
                    สร้างแบบฟอร์มใหม่
                  </span>
                  <span className="mt-1 block text-xs text-gray-500">
                    เริ่มจากแบบฟอร์มว่างและกำหนดข้อมูลเอง
                  </span>
                </button>
                <div className="border border-emerald-200 bg-emerald-50/40 p-4">
                  <p className="text-sm font-bold">ใช้เทมเพลต</p>
                  <select
                    value={selectedTemplateId}
                    onChange={(event) =>
                      setSelectedTemplateId(event.target.value)
                    }
                    className="mt-3 h-10 w-full border border-gray-300 bg-white px-3 text-sm"
                  >
                    <option value="">เลือกเทมเพลต</option>
                    {templates
                      .filter(
                        (template) =>
                          template.category === "consent-form" ||
                          template.fields.length > 0,
                      )
                      .map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.title}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedTemplateId}
                    onClick={startFromTemplate}
                    className="btn-green mt-3 h-10 w-full text-sm disabled:opacity-50"
                  >
                    ใช้เทมเพลตนี้
                  </button>
                  {editorOptionsLoading ? (
                    <p className="mt-2 text-xs text-gray-500">กำลังโหลดเทมเพลต...</p>
                  ) : templates.length === 0 && (
                    <p className="mt-2 text-xs text-amber-700">
                      ยังไม่มีเทมเพลตจากผู้ดูแลระบบ กรุณาสร้างแบบฟอร์มใหม่
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4 p-5">
                <fieldset className="block text-xs font-semibold">
                  <legend>นโยบายที่แบบฟอร์มนี้ครอบคลุม</legend>
                  <p className="mt-1 text-xs font-normal text-gray-500">
                    เลือกได้หลายนโยบาย แต่นโยบายแต่ละฉบับใช้ได้กับแบบฟอร์มเดียวเท่านั้น
                  </p>
                  <div className="mt-2 max-h-48 space-y-2 overflow-y-auto border bg-gray-50 p-3">
                    {editorOptionsLoading ? (
                      <div className="space-y-2" aria-label="กำลังโหลดรายการนโยบาย">
                        {[0, 1, 2].map((item) => (
                          <div key={item} className="h-12 animate-pulse rounded bg-gray-200" />
                        ))}
                      </div>
                    ) : null}
                    {policies.map((policy) => {
                      const alreadyUsed = forms.some(
                        (form) =>
                          (form.policyIds ?? [form.policyId]).includes(policy.id) &&
                          form.id !== editingForm?.id,
                      );
                      const checked = draft.policyIds.includes(policy.id);
                      return (
                        <label
                          key={policy.id}
                          className={`flex items-start gap-3 border bg-white p-3 ${alreadyUsed ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={alreadyUsed}
                            onChange={() => {
                              setError("");
                              setDraft((current) => ({
                                ...current,
                                policyIds: checked
                                  ? current.policyIds.filter((id) => id !== policy.id)
                                  : [...current.policyIds, policy.id],
                              }));
                            }}
                            className="mt-0.5 h-4 w-4 accent-emerald-700"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm text-gray-900">
                              {policy.typeName} · {policy.websiteName}
                            </span>
                            {alreadyUsed && (
                              <span className="mt-0.5 block text-xs font-normal text-amber-700">
                                มีแบบฟอร์มความยินยอมแล้ว
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {!editorOptionsLoading && policies.length === 0 ? (
                    <span className="mt-2 block text-xs font-normal text-amber-700">
                      ยังไม่มีนโยบายในบัญชี กรุณาสร้างนโยบายก่อน
                    </span>
                  ) : policies.every((policy) =>
                      forms.some(
                        (form) =>
                          (form.policyIds ?? [form.policyId]).includes(policy.id) &&
                          form.id !== editingForm?.id,
                      ),
                    ) ? (
                    <span className="mt-2 block text-xs font-normal text-amber-700">
                      นโยบายทั้งหมดมีแบบฟอร์มความยินยอมแล้ว ระบบรองรับ 1
                      แบบฟอร์มต่อนโยบาย
                    </span>
                  ) : null}
                </fieldset>
                <label className="block text-xs font-semibold">
                  ชื่อแบบฟอร์ม
                  <input
                    value={draft.name}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    className="mt-1.5 h-10 w-full border px-3 text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold">
                  คำอธิบาย
                  <textarea
                    value={draft.description}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    className="mt-1.5 min-h-20 w-full border p-3 text-sm"
                  />
                </label>
                <p className="border-l-2 border-amber-500 pl-3 text-xs text-gray-500">
                  ไม่ควรใช้ความยินยอมกับการประมวลผลที่ลูกค้าไม่สามารถปฏิเสธได้อย่างแท้จริง
                </p>
                <div className="border border-gray-200 bg-gray-50 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-gray-700">
                        ฟิลด์ข้อมูล ({draft.fields.length})
                      </p>
                      <p className="mt-1 text-[11px] text-gray-400">
                        ชื่อและอีเมลถูกเพิ่มเป็นค่าเริ่มต้น และแก้ไขหรือลบได้ตามต้องการ
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          fields: [
                            ...current.fields,
                            {
                              id: `field-${Date.now()}`,
                              type: "text",
                              label: "ฟิลด์ใหม่",
                              placeholder: "",
                              required: false,
                              options: [],
                            },
                          ],
                        }))
                      }
                      className="border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700"
                    >
                      + เพิ่มฟิลด์
                    </button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {draft.fields.map((field, index) => (
                      <div
                        key={field.id}
                        className="grid gap-2 border bg-white p-2 sm:grid-cols-12"
                      >
                        <input
                          aria-label="ชื่อฟิลด์"
                          value={field.label}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              fields: current.fields.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, label: event.target.value }
                                  : item,
                              ),
                            }))
                          }
                          className="h-9 border px-2 text-xs sm:col-span-4"
                        />
                        <select
                          aria-label="ประเภทฟิลด์"
                          value={field.type}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              fields: current.fields.map((item, itemIndex) =>
                                itemIndex === index
                                  ? {
                                      ...item,
                                      type: event.target
                                        .value as typeof item.type,
                                    }
                                  : item,
                              ),
                            }))
                          }
                          className="h-9 border px-2 text-xs sm:col-span-3"
                        >
                          {[
                            "text",
                            "email",
                            "textarea",
                            "checkbox",
                            "radio",
                            "select",
                          ].map((value) => (
                            <option key={value}>{value}</option>
                          ))}
                        </select>
                        <input
                          aria-label="ข้อความตัวอย่างหรือตัวเลือก"
                          value={
                            field.type === "select" || field.type === "radio"
                              ? field.options.join(", ")
                              : field.placeholder || ""
                          }
                          placeholder={
                            field.type === "select" || field.type === "radio"
                              ? "ตัวเลือก A, ตัวเลือก B"
                              : "ข้อความตัวอย่าง"
                          }
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              fields: current.fields.map((item, itemIndex) =>
                                itemIndex === index
                                  ? field.type === "select" || field.type === "radio"
                                    ? {
                                        ...item,
                                        options: event.target.value
                                          .split(",")
                                          .map((value) => value.trim())
                                          .filter(Boolean),
                                      }
                                    : {
                                        ...item,
                                        placeholder: event.target.value,
                                      }
                                  : item,
                              ),
                            }))
                          }
                          className="h-9 border px-2 text-xs sm:col-span-3"
                        />
                        <label className="flex items-center gap-1 text-[11px] sm:col-span-1">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                fields: current.fields.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? {
                                        ...item,
                                        required: event.target.checked,
                                      }
                                    : item,
                                ),
                              }))
                            }
                          />
                          บังคับ
                        </label>
                        <button
                          type="button"
                          aria-label="ลบฟิลด์"
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              fields: current.fields.filter(
                                (_, itemIndex) => itemIndex !== index,
                              ),
                            }))
                          }
                          className="text-red-600"
                        >
                          <X className="mx-auto h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => void create()}
                  disabled={draft.policyIds.length === 0}
                  className="btn-green h-10 w-full text-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {editingForm ? "บันทึกการแก้ไข" : "สร้างแบบฟอร์ม"}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
