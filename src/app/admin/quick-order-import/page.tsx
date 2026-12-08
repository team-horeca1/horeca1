'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { Upload, Download, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

interface Row { mobile: string; sku: string; qty: number; customer?: string; listName?: string }
interface CustomerReport { mobile: string; customer: string; status: string; lines: number; matched: number; unmatchedSkus: string[]; listName: string }
interface Report { dryRun: boolean; customers: CustomerReport[]; totals: { customers: number; ready: number; written: number; noAccount: number; unmatchedSkus: number } }

const STATUS_LABEL: Record<string, string> = {
    ready: 'Ready', created: 'Created', updated: 'Updated (replaced)', no_account: 'No account on Horeca1',
    no_business_account: 'No business account', no_valid_lines: 'No SKU matched',
};

function pick(rec: Record<string, unknown>, names: string[]): unknown {
    const keys = Object.keys(rec);
    for (const n of names) {
        const k = keys.find((x) => x.trim().toLowerCase() === n);
        if (k) return rec[k];
    }
    return undefined;
}

export default function QuickOrderImportPage() {
    const [rows, setRows] = useState<Row[]>([]);
    const [fileName, setFileName] = useState('');
    const [report, setReport] = useState<Report | null>(null);
    const [busy, setBusy] = useState(false);

    async function onFile(file: File) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const recs = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        const parsed: Row[] = recs.map((r) => ({
            mobile: String(pick(r, ['mobile', 'phone', 'mobile number']) ?? '').trim(),
            sku: String(pick(r, ['sku', 'item sku', 'sku code']) ?? '').trim(),
            qty: Number(pick(r, ['qty', 'quantity', 'default qty'])),
            customer: String(pick(r, ['customer', 'customer name', 'name']) ?? '').trim() || undefined,
            listName: String(pick(r, ['list', 'list name']) ?? '').trim() || undefined,
        })).filter((r) => r.mobile && r.sku);
        setRows(parsed);
        setFileName(file.name);
        setReport(null);
        if (parsed.length === 0) toast.error('No rows found. Columns needed: Mobile, SKU, Qty.');
    }

    async function run(commit: boolean) {
        setBusy(true);
        try {
            const res = await fetch('/api/v1/admin/quick-order-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows, commit }) });
            const json: { success?: boolean; data?: Report; error?: { message?: string } } = await res.json();
            if (!res.ok || !json.data) throw new Error(json.error?.message ?? 'Import failed');
            setReport(json.data);
            if (commit) toast.success(`${json.data.totals.written} lists written`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Import failed');
        } finally {
            setBusy(false);
        }
    }

    function download(name: string, data: Record<string, unknown>[]) {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Sheet1');
        XLSX.writeFile(wb, name);
    }

    const template = () => download('quick-order-import-template.xlsx', [{ Mobile: '9321667388', Customer: 'Rockville Bar & Diner', SKU: 'EXAMPLE-SKU', Qty: 5, List: 'Usual order' }]);
    const reportFile = () => report && download('quick-order-import-report.xlsx', report.customers.map((c) => ({ Mobile: c.mobile, Customer: c.customer, Status: STATUS_LABEL[c.status] ?? c.status, Lines: c.lines, Matched: c.matched, 'Unmatched SKUs': c.unmatchedSkus.join(', '), List: c.listName })));
    const noAccount = report?.customers.filter((c) => c.status === 'no_account') ?? [];

    return (
        <div className="mx-auto max-w-5xl p-[clamp(1rem,3vw,2rem)]">
            <Link href="/admin/customers" className="text-sm text-gray-500 hover:underline">Back to customers</Link>
            <h1 className="mt-2 text-[clamp(1.25rem,2vw+0.5rem,1.75rem)] font-bold">Import Quick Order Lists</h1>
            <p className="mt-1 text-sm text-gray-600">One row per item. Columns: Mobile, SKU, Qty (Customer and List are optional). Each customer gets one list, items from any supplier, cheapest supplier per SKU. A customer who already has a list with the same name has it replaced. Customers with no account are listed, never created.</p>
            <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={template} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><Download size={16} /> Template</button>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-sm text-white">
                    <Upload size={16} /> Choose file
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
                </label>
                {rows.length > 0 && <span className="self-center text-sm text-gray-600">{fileName}: {rows.length} rows</span>}
            </div>
            {rows.length > 0 && (
                <div className="mt-4 flex gap-2">
                    <button disabled={busy} onClick={() => void run(false)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">{busy && <Loader2 size={16} className="animate-spin" />} Check (no changes)</button>
                    {report?.dryRun && report.totals.ready > 0 && (
                        <button disabled={busy} onClick={() => void run(true)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white"><CheckCircle2 size={16} /> Create {report.totals.ready} lists</button>
                    )}
                </div>
            )}
            {report && (
                <div className="mt-6">
                    <p className="text-sm">{report.dryRun ? 'Check result' : 'Done'}: {report.totals.customers} customers, {report.totals.ready} ready, {report.totals.written} written, {report.totals.noAccount} with no account, {report.totals.unmatchedSkus} unmatched SKUs.</p>
                    <div className="mt-2 flex gap-2">
                        <button onClick={reportFile} className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs"><Download size={14} /> Full report</button>
                        {noAccount.length > 0 && <button onClick={() => download('customers-not-on-horeca1.xlsx', noAccount.map((c) => ({ Mobile: c.mobile, Customer: c.customer })))} className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs"><Download size={14} /> Not on Horeca1 ({noAccount.length})</button>}
                    </div>
                    <div className="mt-3 overflow-x-auto rounded-lg border">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50"><tr><th className="p-2">Mobile</th><th className="p-2">Customer</th><th className="p-2">Status</th><th className="p-2">Matched</th><th className="p-2">Unmatched SKUs</th></tr></thead>
                            <tbody>{report.customers.map((c) => (
                                <tr key={c.mobile} className="border-t"><td className="p-2">{c.mobile}</td><td className="p-2">{c.customer}</td><td className="p-2">{STATUS_LABEL[c.status] ?? c.status}</td><td className="p-2">{c.matched}/{c.lines}</td><td className="p-2">{c.unmatchedSkus.join(', ')}</td></tr>
                            ))}</tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
