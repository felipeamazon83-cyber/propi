'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { useTranslation } from '../../../context/LanguageContext';

type Business = {
  id: string;
  name: string;
  legal_name?: string;
  logo_url?: string | null;
  country: string;
  currency: string;
  fee_payer?: 'business' | 'customer';
  stripe_connected: boolean;
};

type Employee = {
  id: string;
  name: string;
  email?: string;
  active: boolean;
  stripe_account_id?: string | null;
  stripe_onboarding_completed: boolean;
  stripe_status?: 'active' | 'identity_pending' | 'pending';
  onboarding_url?: string;
};

type Location = {
  id: string;
  name: string;
  url: string;
  public_token: string;
  distribution_mode: string;
  employee_percentage: number;
  suggested_amounts: number[];
};

type SettingsSummary = {
  business: Business;
  employees: Employee[];
  locations: Location[];
};

type DeleteTarget = {
  type: 'employee' | 'location';
  id: string;
  name: string;
} | null;

export default function SettingsPage() {
  const { t } = useTranslation();

  const [business, setBusiness] = useState<Business | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [activeModalLink, setActiveModalLink] = useState<{ name: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleteModal, setDeleteModal] = useState<DeleteTarget>(null);
  const [deleting, setDeleting] = useState(false);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || '';

  function showMessage(text: string, isError = false) {
    setError(isError ? text : '');
    setMessage(isError ? '' : text);
  }

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const businesses = await api<{ id: string }[]>('/businesses', {}, true);

      if (!businesses[0]) {
        setBusiness(null);
        setEmployees([]);
        setLocations([]);
        return;
      }

      const summary = await api<SettingsSummary>(
        `/businesses/${businesses[0].id}/settings-summary`,
        {},
        true
      );

      setBusiness(summary.business);
      setLogoPreview(summary.business.logo_url || null);
      setEmployees(summary.employees);
      setLocations(summary.locations);
    } catch (caught) {
      showMessage(caught instanceof Error ? caught.message : 'No se pudo cargar la configuración.', true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  function handleImageChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      showMessage('La imagen no debe superar los 2 MB.', true);
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      setLogoPreview(base64String);
    };
    reader.readAsDataURL(file);
  }

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = {
      name: String(data.get('name')),
      legal_name: String(data.get('legal_name') || '') || null,
      logo_url: logoPreview || null,
      country: String(data.get('country')).toUpperCase(),
      currency: String(data.get('currency')).toUpperCase(),
      fee_payer: String(data.get('fee_payer') || 'business'),
    };

    try {
      if (business) {
        const updated = await api<Business>(
          `/businesses/${business.id}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          true
        );
        setBusiness((prev) => (prev ? { ...prev, ...updated } : updated));
      } else {
        const created = await api<Business>('/businesses', { method: 'POST', body: JSON.stringify(payload) }, true);
        setBusiness(created);
      }
      showMessage('Datos del negocio guardados correctamente.');
    } catch (caught) {
      showMessage(caught instanceof Error ? caught.message : 'No se pudo guardar el negocio.', true);
    }
  }

  async function addEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!business) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const name = String(formData.get('name')).trim();
    const email = String(formData.get('email') || '').trim();

    try {
      const created = await api<Employee>(
        `/businesses/${business.id}/employees`,
        { method: 'POST', body: JSON.stringify({ name, email }) },
        true
      );

      form.reset();
      showMessage('Empleado añadido correctamente.');
      setEmployees((prev) => [...prev, created]);

      if (created.onboarding_url) {
        setActiveModalLink({ name: created.name, url: created.onboarding_url });
      }
    } catch (caught) {
      showMessage(caught instanceof Error ? caught.message : 'No se pudo añadir el empleado.', true);
    }
  }

  async function addLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!business) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      name: String(data.get('name')),
      type: String(data.get('type')),
      distribution_mode: String(data.get('mode')),
      fixed_employee_id: String(data.get('employee') || '') || null,
      employee_percentage: Number(data.get('percentage')),
      suggested_amounts: String(data.get('tips'))
        .split(',')
        .map((value) => Number(value.trim()))
        .filter((value) => value > 0),
    };

    try {
      const created = await api<Location>(
        `/businesses/${business.id}/locations`,
        { method: 'POST', body: JSON.stringify(payload) },
        true
      );

      form.reset();
      showMessage('QR/NFC creado correctamente.');
      setLocations((prev) => [...prev, created]);
    } catch (caught) {
      showMessage(caught instanceof Error ? caught.message : 'No se pudo crear la ubicación.', true);
    }
  }

  async function confirmDelete() {
    if (!business || !deleteModal) return;
    const target = deleteModal;
    setDeleting(true);

    try {
      if (target.type === 'employee') {
        await api(`/businesses/${business.id}/employees/${target.id}`, { method: 'DELETE' }, true);
        setEmployees((prev) => prev.filter((emp) => emp.id !== target.id));
        showMessage('Empleado eliminado correctamente.');
      } else {
        await api(`/businesses/${business.id}/locations/${target.id}`, { method: 'DELETE' }, true);
        setLocations((prev) => prev.filter((loc) => loc.id !== target.id));
        showMessage('Ubicación eliminada correctamente.');
      }
    } catch (caught) {
      showMessage(caught instanceof Error ? caught.message : 'No se pudo completar la eliminación.', true);
      await loadDashboard();
    } finally {
      setDeleteModal(null);
      setDeleting(false);
    }
  }

  async function handleReissueLink(employee: Employee) {
    if (!business) return;

    try {
      const res = await api<{ onboarding_url: string }>(
        `/businesses/${business.id}/employees/${employee.id}/onboarding-link`,
        { method: 'GET' },
        true
      );

      if (res?.onboarding_url) {
        setActiveModalLink({ name: employee.name, url: res.onboarding_url });
      } else {
        showMessage('No se pudo obtener el enlace de registro de Stripe.', true);
      }
    } catch (caught) {
      const errorMsg = caught instanceof Error ? caught.message : '';
      showMessage(errorMsg || 'No se pudo generar el enlace de vinculación.', true);
    }
  }

  function handleCopyLink() {
    if (!activeModalLink) return;
    void navigator.clipboard.writeText(activeModalLink.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <main className="glow mx-auto min-h-screen w-full max-w-5xl min-w-0 overflow-x-hidden p-4 sm:p-8 text-slate-300">
        Cargando configuración…
      </main>
    );
  }

  return (
    <main className="glow mx-auto min-h-screen w-full max-w-5xl min-w-0 overflow-x-hidden px-3 py-5 sm:px-5 sm:py-10">
      <header className="mb-6 flex min-w-0 flex-col gap-4 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-bold text-orange-300">
            · {t('Settings.sectionBadge')}
          </p>

          <div className="mt-3 min-w-0">
            <h1 className="break-words text-2xl font-black sm:text-4xl text-white">
              {business ? business.name : 'Configura tu negocio'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {t('Settings.subtitle')}
            </p>
          </div>
        </div>
      </header>

      {error && (
        <p className="mt-5 break-words rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">
          {error}
        </p>
      )}
      {message && (
        <p className="mt-5 break-words rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-400">
          {message}
        </p>
      )}

      <section className="card mt-6 w-full max-w-full min-w-0 overflow-x-hidden sm:mt-8">
        <h2 className="text-xl font-bold text-white">{t('Settings.section1Title')}</h2>
        <form onSubmit={saveBusiness} className="mt-4 grid w-full min-w-0 gap-4 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="block text-sm font-medium text-slate-200">{t('Settings.tradeName')}</span>
            <input
              className="field mt-1.5 w-full min-w-0 max-w-full"
              name="name"
              required
              defaultValue={business?.name || ''}
            />
          </label>
          <label className="block min-w-0">
            <span className="block text-sm font-medium text-slate-200">{t('Settings.legalName')}</span>
            <input
              className="field mt-1.5 w-full min-w-0 max-w-full"
              name="legal_name"
              defaultValue={business?.legal_name || ''}
            />
          </label>

          <div className="min-w-0 sm:col-span-2">
            <span className="block text-sm font-medium text-slate-300">{t('Settings.logoLabel')}</span>
            <div className="mt-2.5 flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
              {logoPreview ? (
                <img
                  src={logoPreview}
                  alt="Vista previa del logo"
                  className="h-16 w-16 shrink-0 rounded-xl border border-white/10 object-cover shadow"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/5 text-2xl font-bold text-orange-400">
                  {business?.name?.charAt(0) || 'R'}
                </div>
              )}

              <div className="flex w-full min-w-0 flex-1 flex-col gap-1.5">
                <input
                  type="file"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={handleImageChange}
                  className="w-full max-w-full min-w-0 text-xs text-slate-400 file:mr-2.5 file:rounded-lg file:border-0 file:bg-orange-500/20 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-orange-300 hover:file:bg-orange-500/30"
                />
                <span className="break-words text-[11px] text-slate-500">{t('Settings.logoFormats')}</span>
              </div>
            </div>
          </div>

          <label className="block min-w-0">
            <span className="block text-sm font-medium text-slate-200">{t('Settings.country')}</span>
            <input
              className="field mt-1.5 w-full min-w-0 max-w-full"
              name="country"
              required
              maxLength={2}
              defaultValue={business?.country || 'ES'}
            />
          </label>
          <label className="block min-w-0">
            <span className="block text-sm font-medium text-slate-200">{t('Settings.currency')}</span>
            <input
              className="field mt-1.5 w-full min-w-0 max-w-full"
              name="currency"
              required
              maxLength={3}
              defaultValue={business?.currency || 'EUR'}
            />
          </label>

          <label className="block min-w-0 sm:col-span-2">
            <span className="block text-sm font-medium text-slate-200">{t('Settings.feeTitle')}</span>
            <p className="mt-1 text-xs font-normal text-slate-400">
              {t('Settings.feeSubtitle')}
            </p>
            <select
              className="field mt-2 w-full min-w-0 max-w-full truncate pr-8"
              name="fee_payer"
              key={business?.fee_payer || 'business'}
              defaultValue={business?.fee_payer || 'business'}
            >
              <option value="business">{t('Settings.feeMerchant')}</option>
              <option value="customer">{t('Settings.feeCustomer')}</option>
            </select>
          </label>

          <button type="submit" className="btn btn-primary w-full min-w-0 sm:col-span-2">
            {business ? t('Settings.saveData') : 'Crear mi negocio'}
          </button>
        </form>
      </section>

      {business && (
        <>
          <section className="card mt-5 w-full max-w-full min-w-0 overflow-x-hidden">
            <h2 className="text-xl font-bold text-white">{t('Settings.section2Title')}</h2>
            <p className="mt-1 text-sm text-slate-400">
              {t('Settings.stripeNotice')}
            </p>
            <button
              type="button"
              className="btn btn-secondary mt-3"
              onClick={async () => {
                try {
                  const result = await api<{ onboarding_url: string }>(
                    `/stripe/connect?business_id=${business.id}`,
                    { method: 'POST' },
                    true
                  );
                  window.location.assign(result.onboarding_url);
                } catch (caught) {
                  showMessage(caught instanceof Error ? caught.message : 'No se pudo abrir Stripe.', true);
                }
              }}
            >
              {business.stripe_connected ? t('Settings.manageStripe') : 'Conectar Stripe'}
            </button>

            <div className="mt-4 flex flex-col gap-2.5">
              {employees.length ? (
                employees.map((employee) => (
                  <div
                    key={employee.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-4 text-slate-200"
                  >
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="truncate font-semibold text-white">{employee.name}</p>
                      {employee.email ? (
                        <p className="truncate text-xs text-slate-400">{employee.email}</p>
                      ) : (
                        <span className="text-[11px] italic text-amber-400/80">⚠️ Sin correo asignado</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {employee.stripe_status === 'active' || employee.stripe_onboarding_completed ? (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-400">
                          ✅ Activo
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleReissueLink(employee)}
                          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-orange-500/30 bg-orange-500/20 px-3 py-1.5 text-xs font-semibold text-orange-300 transition-colors hover:bg-orange-500/30"
                        >
                          <span>{t('Settings.pendingIban')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setDeleteModal({ type: 'employee', id: employee.id, name: employee.name })}
                        className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-500/20 hover:text-red-400"
                        title={`Eliminar a ${employee.name}`}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-400">No hay empleados registrados en este negocio.</p>
              )}
            </div>

            <form className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2" onSubmit={addEmployee}>
              <input
                className="field w-full min-w-0 max-w-full"
                name="name"
                required
                placeholder="Nombre del empleado"
              />
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                <input
                  className="field w-full min-w-0 max-w-full flex-1"
                  name="email"
                  type="email"
                  placeholder="Correo electrónico"
                />
                <button type="submit" className="btn btn-primary shrink-0 whitespace-nowrap">
                  {t('Settings.addMember')}
                </button>
              </div>
            </form>
          </section>

          <section className="card mt-5 w-full max-w-full min-w-0 overflow-x-hidden">
            <h2 className="text-xl font-bold text-white">{t('Settings.section3Title')}</h2>
            <form className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2" onSubmit={addLocation}>
              <input
                className="field w-full min-w-0 max-w-full"
                name="name"
                required
                placeholder="Mesa 1 / Barra / Terraza"
              />
              <select className="field w-full min-w-0 max-w-full" name="type">
                <option value="table">{t('Settings.tableLabel')}</option>
                <option value="bar">Barra</option>
                <option value="area">Zona / Terraza</option>
              </select>
              <select className="field w-full min-w-0 max-w-full" name="mode">
                <option value="employee">{t('Settings.modeClientChoice')}</option>
                <option value="team">Bote común (Pool)</option>
                <option value="custom">Personalizado</option>
              </select>
              <select className="field w-full min-w-0 max-w-full" name="employee">
                <option value="">{t('Settings.modeNoEmployee')}</option>
                {employees
                  .filter((employee) => employee.active)
                  .map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
              </select>
              <label className="block min-w-0">
                <span className="block text-sm font-medium text-slate-200">{t('Settings.employeeShare')}</span>
                <input
                  className="field mt-1.5 w-full min-w-0 max-w-full"
                  name="percentage"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue="100"
                />
              </label>
              <label className="block min-w-0">
                <span className="block text-sm font-medium text-slate-200">{t('Settings.suggestedTips')}</span>
                <input
                  className="field mt-1.5 w-full min-w-0 max-w-full"
                  name="tips"
                  defaultValue="1,2,3,5"
                />
              </label>
              <button type="submit" className="btn btn-primary w-full min-w-0 sm:col-span-2" disabled={!employees.length}>
                {t('Settings.createQrNfc')}
              </button>
            </form>

            <div className="mt-6 min-w-0 rounded-2xl border border-orange-500/20 bg-orange-500/5 p-4 sm:p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-500/20 text-lg">
                  📲
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white">{t('Settings.nfcBoxTitle')}</h3>
                  <p className="text-xs text-slate-400">{t('Settings.nfcBoxSubtitle')}</p>
                </div>
              </div>

              <div className="mt-4 grid min-w-0 gap-3 text-sm sm:grid-cols-3">
                <div className="min-w-0 rounded-xl border border-white/5 bg-slate-900/60 p-3.5">
                  <div className="flex items-center gap-2 font-semibold text-orange-300">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-xs font-bold text-orange-400">
                      1
                    </span>
                    <span className="min-w-0">{t('Settings.nfcStep1Title')}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300">
                    {t('Settings.nfcStep1Desc')}
                  </p>
                </div>

                <div className="min-w-0 rounded-xl border border-white/5 bg-slate-900/60 p-3.5">
                  <div className="flex items-center gap-2 font-semibold text-orange-300">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-xs font-bold text-orange-400">
                      2
                    </span>
                    <span className="min-w-0">{t('Settings.nfcStep2Title')}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300">
                    {t('Settings.nfcStep2Desc')}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <a
                      href="https://apps.apple.com/app/nfc-tools/id1252962749"
                      target="_blank"
                      rel="noreferrer"
                      className="rounded bg-white/10 px-2 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-white/20"
                    >
                      App Store ↗
                    </a>
                    <a
                      href="https://play.google.com/store/apps/details?id=com.wakdev.wdnfc"
                      target="_blank"
                      rel="noreferrer"
                      className="rounded bg-white/10 px-2 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-white/20"
                    >
                      Google Play ↗
                    </a>
                    <a
                      href="https://nfc.software/es"
                      target="_blank"
                      rel="noreferrer"
                      className="rounded bg-orange-500/20 px-2 py-1 text-[11px] font-semibold text-orange-300 transition-colors hover:bg-orange-500/30"
                    >
                      {t('Settings.officialWeb')}
                    </a>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border border-white/5 bg-slate-900/60 p-3.5">
                  <div className="flex items-center gap-2 font-semibold text-orange-300">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-500/20 text-xs font-bold text-orange-400">
                      3
                    </span>
                    <span className="min-w-0">{t('Settings.nfcStep3Title')}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-300">
                    {t('Settings.nfcStep3Desc')}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {locations.map((location) => {
                const publicUrl =
                  typeof window !== 'undefined'
                    ? `${window.location.origin}/l/${location.public_token}`
                    : location.url;

                return (
                  <article className="min-w-0 rounded-xl border border-white/10 bg-white/5 p-4" key={location.id}>
                    <b className="break-words text-white">{location.name}</b>
                    <p className="mt-1 break-words text-sm text-slate-400">
                      {location.distribution_mode} · {location.employee_percentage}% empleado ·{' '}
                      {location.suggested_amounts.join(' €, ')} €
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <a className="btn btn-secondary" href={publicUrl} target="_blank" rel="noreferrer">
                        {t('Settings.testQr')}
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          void navigator.clipboard.writeText(publicUrl).then(() =>
                            showMessage('URL NFC copiada. Abre NFC Tools para grabarla en tu pegatina.')
                          );
                        }}
                      >
                        {t('Settings.copyNfcUrl')}
                      </button>

                      <a
                        className="btn btn-primary inline-flex items-center gap-1.5"
                        href={`${apiUrl}/public/locations/${location.public_token}/card.png`}
                        download={`tarjeta-propi-${location.name}.png`}
                      >
                        <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                          />
                        </svg>
                        {t('Settings.tableCard')}
                      </a>

                      <button
                        type="button"
                        className="btn border border-red-500/20 bg-red-500/10 text-red-400 transition-colors hover:bg-red-500/20 sm:ml-auto"
                        onClick={() => setDeleteModal({ type: 'location', id: location.id, name: location.name })}
                      >
                        {t('Settings.delete')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}

      {/* Modal Enlace Stripe Connect */}
      {activeModalLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">
              Vincular IBAN de {activeModalLink.name}
            </h3>
            <p className="mt-2 text-sm text-slate-400">
              Comparte este enlace con el empleado para que ingrese su IBAN en Stripe y pueda recibir sus propinas directamente:
            </p>

            <div className="mt-4 flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 p-2">
              <input
                type="text"
                readOnly
                value={activeModalLink.url}
                className="w-full min-w-0 bg-transparent px-2 text-xs text-slate-300 outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="shrink-0 whitespace-nowrap rounded bg-orange-500 px-3 py-1 text-xs font-bold text-slate-950 transition-colors hover:bg-orange-400"
              >
                {copied ? '¡Copiado!' : 'Copiar'}
              </button>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <a
                href={activeModalLink.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10"
              >
                Abrir enlace ↗
              </a>
              <button
                type="button"
                onClick={() => setActiveModalLink(null)}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-700"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmación Eliminación */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">
              ¿Eliminar {deleteModal.type === 'employee' ? 'empleado' : 'ubicación'}?
            </h3>
            <p className="mt-2 text-sm text-slate-400">
              ¿Estás seguro de que deseas eliminar <strong className="text-white">{deleteModal.name}</strong>?
              Esta acción no se puede deshacer.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                disabled={deleting}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-700 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Eliminando…' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
