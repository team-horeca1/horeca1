'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { Upload, Download, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

interface MissingRow {
    userId: string; mobile: string; email: string; currentName: string; currentBusinessName: string;
    currentPincode: string; missing: string[]; signedUp: string;
}
interface SheetRow { userId: string; mobile: string; newName: string; newBusinessName: string; newPincode: string }
interface RowResult { key: string; status: string; reason?: string; fullName?: string; businessName?: string; pincode?: string; served?: boolean }
interface Report { dryRun: boolean; rows: RowResult[]; totals: { rows: number; ready: number; updated: number; skipped: number; invalid: number; notServed: number } }

const STATUS_LABEL: Record<string, string> = {
    ready: 'Ready', updated: 'Updated', not_found: 'Customer not found', nothing_missing: 'Already complete',
    no_new_values: 'No new value in sheet', incomplete: 'Still incomplete', invalid: 'Invalid value',
};
const FIELD_LABEL: Record<string, string> = { fullName: 'name', businessName: 'business name', pincode: 'pincode' };

function pick(rec: Record<string, unknown>, names: string[]): unknown {
    const keys = Object.keys(rec);
    for (const n of names) {
        const k = keys.find((x) => x.trim().toLowerCase() === n);
        if (k) return rec[k];
    }
    return undefined;
}

export default function CustomerDetailsPage() {
    const [total, setTotal] = useState<number | null>(null);
    const [rows, setRows] = useState<SheetRow[]>([]);
    const [fileName, setFileName] = useState('');
    const [report, setReport] = useState<Report | null>(null);
    const [busy, setBusy] = useState(false);

    async function downloadMissing() {
        setBusy(true);
        try {
            const res = await fetch('/api/v1/admin/customer-details');
            const json: { data?: { total: number; rows: MissingRow[] }; error?: { message?: string } } = await res.json();
            if (!res.ok || !json.data) throw new Error(json.error?.message ?? 'Could not load the list');
            setTotal(json.data.total);
            if (json.data.total === 0) { toast.success('Every customer has all three details'); return; }
            const sheet = json.data.rows.map((r) => ({
                'Customer ID': r.userId,
                Mobile: r.mobile,
                Email: r.email,
                'Current name': r.currentName,
                'Current business name': r.currentBusinessName,
                'Current pincode': r.currentPincode,
                Missing: r.missing.map((m) => FIELD_LABEL[m] ?? m).join(' + '),
                'Signed up': r.signedUp,
                'New name': '',
                'New business name': '',
                'New pincode': '',
            }));
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), 'Customers');
            XLSX.writeFile(wb, `customers-missing-details-${new Date().toISOString().slice(0, 10)}.xlsx`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Could not load the list');
        } finally {
            setBusy(false);
        }
    }

    async function onFile(file: File) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const recs = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        const parsed: SheetRow[] = recs.map((r) => ({
            userId: String(pick(r, ['customer id', 'user id', 'id']) ?? '').trim(),
            mobile: String(pick(r, ['mobile', 'phone', 'mobile number']) ?? '').trim(),
            newName: String(pick(r, ['new name']) ?? '').trim(),
            newBusinessName: String(pick(r, ['new business name']) ?? '').trim(),
            newPincode: String(pick(r, ['new pincode']) ?? '').trim(),
        })).filter((r) => (r.userId || r.mobile) && (r.newName || r.newBusinessName || r.newPincode));
        setRows(parsed);
        setFileName(file.name);
        setReport(null);
        if (parsed.length === 0) toast.error('No filled rows found. Fill the New name, New business name or New pincode columns.');
    }

    async function run(commit: boolean) {
        setBusy(true);
        try {
            const res = await fetch('/api/v1/admin/customer-details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows, commit }) });
            const json: { data?: Report; error?: { message?: string } } = await res.json();
            if (!res.ok || !json.data) throw new Error(json.error?.message ?? 'Upload failed');
            setReport(json.data);
            if (commit) toast.success(`${json.data.totals.updated} customers updated`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Upload failed');
        } finally {
            setBusy(false);
        }
    }

    function reportFile() {
        if (!report) return;
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(report.rows.map((r) => ({
            Key: r.key, Status: STATUS_LABEL[r.status] ?? r.status, Reason: r.reason ?? '', Name: r.fullName ?? '',
            'Business name': r.businessName ?? '', Pincode: r.pincode ?? '', Served: r.served === undefined ? '' : r.served ? 'Yes' : 'No',
        }))), 'Report');
        XLSX.writeFile(wb, 'customer-details-report.xlsx');
    }

    return (
        <div className="mx-auto max-w-5xl p-[clamp(1rem,3vw,2rem)]">
            <Link href="/admin/customers" className="text-sm text-gray-500 hover:underline">Back to customers</Link>
            <h1 className="mt-2 text-[clamp(1.25rem,2vw+0.5rem,1.75rem)] font-bold">Customer details</h1>
            <p className="mt-1 text-sm text-gray-600">
                Every customer needs a real name, a business or restaurant name and a 6-digit pincode. Download the customers who still lack any of these, fill the New name, New business name and New pincode columns, then upload the sheet here.
                Check first, then confirm. A sheet only fills a missing value. A value a customer already has is never changed. Nothing is deleted.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
                <button disabled={busy} onClick={() => void downloadMissing()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                    {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Download customers missing details
                </button>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-sm text-white">
                    <Upload size={16} /> Choose filled sheet
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
                </label>
                {total !== null && <span className="text-sm text-gray-600">{total} customers missing details</span>}
                {rows.length > 0 && <span className="text-sm text-gray-600">{fileName}: {rows.length} filled rows</span>}
            </div>
            {rows.length > 0 && (
                <div className="mt-4 flex gap-2">
                    <button disabled={busy} onClick={() => void run(false)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">{busy && <Loader2 size={16} className="animate-spin" />} Check (no changes)</button>
                    {report?.dryRun && report.totals.ready > 0 && (
                        <button disabled={busy} onClick={() => void run(true)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white"><CheckCircle2 size={16} /> Update {report.totals.ready} customers</button>
                    )}
                </div>
            )}
            {report && (
                <div className="mt-6">
                    <p className="text-sm">
                        {report.dryRun ? 'Check result' : 'Done'}: {report.totals.rows} rows, {report.totals.ready} ready, {report.totals.updated} updated, {report.totals.skipped} skipped, {report.totals.invalid} invalid, {report.totals.notServed} in pincodes with no supplier yet.
                    </p>
                    <div className="mt-2"><button onClick={reportFile} className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs"><Download size={14} /> Full report</button></div>
                    <div className="mt-3 overflow-x-auto rounded-lg border">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50"><tr><th className="p-2">Customer</th><th className="p-2">Status</th><th className="p-2">Name</th><th className="p-2">Business name</th><th className="p-2">Pincode</th><th className="p-2">Note</th></tr></thead>
                            <tbody>{report.rows.map((r, i) => (
                                <tr key={`${r.key}-${i}`} className="border-t">
                                    <td className="p-2">{r.key}</td><td className="p-2">{STATUS_LABEL[r.status] ?? r.status}</td>
                                    <td className="p-2">{r.fullName ?? ''}</td><td className="p-2">{r.businessName ?? ''}</td>
                                    <td className="p-2">{r.pincode ?? ''}{r.served === false ? ' (no supplier yet)' : ''}</td><td className="p-2">{r.reason ?? ''}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
