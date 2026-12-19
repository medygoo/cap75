/* ============================================================
   DOXTEHAD — Carnet de Budget (vue unifiée sur Supabase / Cap75Data)
   - Synchronisé en temps réel avec la même base Supabase que CAP FIN
   - Multi-devises complet ($ USD, FC CDF, € EUR)
   - Règles personnalisables héritées du profil CAP FIN
   - Modales propres (zéro prompt/alert/confirm), icônes SVG, CSP strict
   ============================================================ */
/* global Blob, URL, atob, TextDecoder, navigator, FormData */

(function () {
  'use strict';

  const PAGE_TITLES = {
    dashboard: 'Tableau de bord',
    transactions: 'Opérations',
    projects: 'Projets',
    reports: 'Rapports',
    forecast: 'Prévisions'
  };

  const CATEGORIES = {
    Revenu: ['Salaire', 'Activité secondaire', 'Vente', 'Prime', 'Autre revenu'],
    Dépense: ['Loyer', 'Alimentation', 'Transport', 'Santé', 'Éducation', 'Communication', 'Loisirs', 'Autre dépense'],
    Épargne: ['Épargne générale', 'Fonds d’urgence', 'Tontine', 'Autre épargne'],
    Projet: ['Investissement', 'Immobilier', 'Équipement', 'Formation', 'Autre']
  };

  const LEGACY_TYPE_MAP = {
    income: 'Revenu',
    expense: 'Dépense',
    saving: 'Épargne',
    project: 'Projet'
  };

  const SVG = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    forecast: '<path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/>',
    coins: '<path d="M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    logout: '<path d="M15 4h4v16h-4M10 17l5-5-5-5M15 12H3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6z"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    upload: '<path d="M12 20V8M7 13l5-5 5 5M4 4h16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
  };

  function ico(name) {
    return `<svg class="cb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name] || ''}</svg>`;
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  }

  function pct(n, total) {
    return total ? Math.round((n / total) * 100) : 0;
  }

  function curSymbol(cur) {
    return cur === 'CDF' ? 'FC' : cur === 'EUR' ? '€' : '$';
  }

  function formatCur(n, cur) {
    const F = window.Cap75Finance;
    if (F && typeof F.formatMoney === 'function') {
      return F.formatMoney(Number(n) || 0, cur || 'USD');
    }
    const num = Number(n) || 0;
    if (cur === 'CDF') return `${Math.round(num).toLocaleString('fr-FR').replace(/\u00a0/g, ' ')} FC`;
    if (cur === 'EUR') return `${num.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ')} €`;
    return `${num.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ')} $`;
  }

  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function validateBackup(parsed) {
    const data = parsed && parsed.data ? parsed.data : parsed;
    if (!data || !Array.isArray(data.transactions) || !Array.isArray(data.projects)) {
      throw new Error('Le fichier ne contient pas une sauvegarde DOXTEHAD valide.');
    }
    if (data.transactions.length > 5000 || data.projects.length > 500) {
      throw new Error('La sauvegarde dépasse la taille maximale autorisée.');
    }
    if (
      data.transactions.some(
        (t) =>
          !t ||
          !['income', 'expense', 'saving', 'project', 'Revenu', 'Dépense', 'Épargne', 'Projet'].includes(t.type) ||
          !Number.isFinite(Number(t.amount)) ||
          Number(t.amount) <= 0 ||
          Number(t.amount) > 1e12 ||
          typeof t.date !== 'string' ||
          !ISO_DATE_RE.test(t.date.slice(0, 10))
      )
    ) {
      throw new Error('Certaines opérations du fichier sont invalides.');
    }
    if (
      data.projects.some(
        (p) =>
          !p ||
          typeof (p.title || p.name) !== 'string' ||
          !Number.isFinite(Number(p.target)) ||
          Number(p.target) <= 0 ||
          Number(p.target) > 1e12
      )
    ) {
      throw new Error('Certains projets du fichier sont invalides.');
    }
    return {
      transactions: data.transactions,
      projects: data.projects,
      forecasts: data.forecasts && typeof data.forecasts === 'object' ? data.forecasts : {}
    };
  }

  function mount(container, options) {
    const opts = options || {};
    const D = window.Cap75Data;
    const F = window.Cap75Finance;
    const S = D.state;
    const userId = opts.userId || (S.profile && S.profile.id) || 'default';
    const forecastKey = `doxtehad-forecasts-${userId}`;
    const displayCur = ['USD', 'CDF', 'EUR'].includes(opts.displayCurrency) ? opts.displayCurrency : 'USD';
    const rates = Object.assign({ USD: 1, CDF: 2850, EUR: 0.92 }, (S.profile && S.profile.rates) || {}, opts.rates || {});
    const rules = Object.assign({ depensesMax: 75, projetsMax: 15, epargneMin: 10 }, (S.profile && S.profile.rules) || {});
    const curLabel = curSymbol(displayCur);
    const isDark = Boolean(opts.dark);

    const toast = (msg, type) => (opts.toast ? opts.toast(msg, type) : null);
    const openModal = opts.openModal;
    const closeModal = opts.closeModal;
    const confirmBox = opts.confirmBox;

    const toDisplay = (amount, fromCur) => F.convert(Number(amount) || 0, fromCur || 'USD', displayCur, rates);
    const money = (n) => formatCur(n, displayCur);

    function loadForecasts() {
      try {
        return JSON.parse(localStorage.getItem(forecastKey) || '{}') || {};
      } catch {
        return {};
      }
    }

    let forecasts = loadForecasts();
    function saveForecasts() {
      try {
        localStorage.setItem(forecastKey, JSON.stringify(forecasts));
      } catch {
        /* quota dépassé */
      }
    }

    function pickAccountId(currency) {
      const active = (S.accounts || []).filter((a) => !a.archived);
      const exact = active.find((a) => a.currency === currency);
      return (exact || active[0] || {}).id || null;
    }

    function projectSavedAmount(p) {
      const baseSaved = Number(p.initial_saved) || 0;
      const contribs = (S.operations || [])
        .filter((o) => o.type === 'Projet' && o.project_id === p.id)
        .reduce((s, o) => s + F.convert(Number(o.amount) || 0, o.currency || 'USD', 'USD', rates), 0);
      return baseSaved + contribs;
    }

    const now = new Date();
    const monthNow = now.toISOString().slice(0, 7);
    const todayStr = now.toISOString().slice(0, 10);
    const filterState = { type: 'ALL', currency: 'ALL', q: '' };
    let activePage = opts.initialPage || 'dashboard';

    container.innerHTML = `
      <div class="cb-app" id="cb-app">
        <header class="cb-header">
          <div class="cb-header-inner">
            <div class="cb-header-top">
              <div class="cb-brand-block">
                <div class="cb-brand">DOXTEHAD · SYNCHRONISÉ CLOUD</div>
                <div class="cb-title">Carnet de Budget</div>
              </div>
              <div class="cb-mode-pill" role="tablist" aria-label="Choisir l'espace">
                <button type="button" class="cb-mode-opt active" aria-selected="true">Carnet</button>
                <button type="button" class="cb-mode-opt" data-action="switch-mode" data-mode="capfin" aria-selected="false">CAP FIN</button>
              </div>
            </div>
            <div class="cb-header-bar">
              <div class="cb-slogan">1 $ = ${Math.round(rates.CDF).toLocaleString('fr-FR').replace(/\u00a0/g, ' ')} FC · Règle ${rules.depensesMax}/${rules.projetsMax}/${rules.epargneMin}</div>
              <div class="cb-header-actions">
                <div class="cb-cur-switch" role="group" aria-label="Devise d'affichage">
                  <button type="button" class="cb-cur-opt ${displayCur === 'USD' ? 'active' : ''}" data-action="set-currency" data-currency="USD" aria-pressed="${displayCur === 'USD'}">$</button>
                  <button type="button" class="cb-cur-opt ${displayCur === 'CDF' ? 'active' : ''}" data-action="set-currency" data-currency="CDF" aria-pressed="${displayCur === 'CDF'}">FC</button>
                  <button type="button" class="cb-cur-opt ${displayCur === 'EUR' ? 'active' : ''}" data-action="set-currency" data-currency="EUR" aria-pressed="${displayCur === 'EUR'}">€</button>
                </div>
                <button type="button" class="cb-conv-btn" data-action="open-converter" aria-label="Convertisseur FC, Dollars et Euros">
                  ${ico('coins')}<span>FC ↔ $</span>
                </button>
                <button type="button" class="cb-icon-btn" data-action="toggle-theme" aria-label="${isDark ? 'Mode clair' : 'Mode sombre'}" title="${isDark ? 'Mode clair' : 'Mode sombre'}">
                  ${ico(isDark ? 'sun' : 'moon')}
                </button>
                <button type="button" class="cb-icon-btn" data-action="signout" aria-label="Se déconnecter" title="Se déconnecter">
                  ${ico('logout')}
                </button>
              </div>
            </div>
          </div>
        </header>
        ${opts.tickerHTML || ''}
        <main class="cb-main">
          <div class="cb-month">
            <div>
              <strong id="cb-pageTitle">Tableau de bord</strong>
              <div class="cb-muted">Affichage global en <strong>${displayCur === 'CDF' ? 'Francs congolais (FC)' : displayCur === 'EUR' ? 'Euros (€)' : 'Dollars ($ USD)'}</strong></div>
            </div>
            <input id="cb-month" type="month" aria-label="Mois" value="${monthNow}">
          </div>

          <section id="cb-dashboard">
            <div id="cb-onboarding" class="cb-onboard cb-hidden">
              <div class="cb-onboard-head">
                <strong>Commencez en 10 secondes</strong>
                <button type="button" class="cb-close-x" data-cb-close="onboarding" aria-label="Fermer ce message" title="Fermer">×</button>
              </div>
              <p class="cb-muted">Ajoutez votre premier revenu du mois (en $, FC ou €) pour activer vos repères ${rules.depensesMax} / ${rules.projetsMax} / ${rules.epargneMin} et synchroniser avec CAP FIN.</p>
              <button type="button" class="cb-btn gold" data-cb-go="transactions">${ico('plus')} Ajouter un revenu</button>
            </div>

            <div class="cb-grid">
              <div class="cb-card cb-metric"><small>Revenus du mois</small><strong id="cb-mIncome">${money(0)}</strong></div>
              <div class="cb-card cb-metric"><small>Dépenses</small><strong id="cb-mExpenses">${money(0)}</strong></div>
              <div class="cb-card cb-metric"><small>Projets</small><strong id="cb-mProjects">${money(0)}</strong></div>
              <div class="cb-card cb-metric"><small>Épargne</small><strong id="cb-mSavings">${money(0)}</strong></div>
            </div>

            <div class="cb-section-title">Mes caisses ($, FC, €)</div>
            <div class="cb-guidance-grid" id="cb-caisses"></div>

            <div class="cb-section-title">Vos repères en valeur (${rules.depensesMax} / ${rules.projetsMax} / ${rules.epargneMin})</div>
            <div class="cb-guidance-grid">
              <div class="cb-guidance-card cb-expense-guide">
                <div class="cb-guide-head"><strong>Dépenses</strong><span class="cb-guide-limit">Max ${rules.depensesMax} %</span></div>
                <div class="cb-guide-target">Repère : <strong id="cb-gExpenseTarget">${money(0)}</strong></div>
                <div id="cb-gExpenseMessage" class="cb-guide-message neutral">Ajoutez vos revenus pour calculer votre repère.</div>
              </div>
              <div class="cb-guidance-card cb-project-guide">
                <div class="cb-guide-head"><strong>Projets</strong><span class="cb-guide-limit">Max ${rules.projetsMax} %</span></div>
                <div class="cb-guide-target">Repère : <strong id="cb-gProjectTarget">${money(0)}</strong></div>
                <div id="cb-gProjectMessage" class="cb-guide-message neutral">Ajoutez vos revenus pour calculer votre repère.</div>
              </div>
              <div class="cb-guidance-card cb-saving-guide">
                <div class="cb-guide-head"><strong>Épargne</strong><span class="cb-guide-limit">Min ${rules.epargneMin} %</span></div>
                <div class="cb-guide-target">Objectif : <strong id="cb-gSavingTarget">${money(0)}</strong></div>
                <div id="cb-gSavingMessage" class="cb-guide-message neutral">Ajoutez vos revenus pour calculer votre objectif.</div>
              </div>
            </div>

            <div class="cb-card">
              <div class="cb-row"><strong>Répartition réelle</strong><span class="cb-pill" id="cb-budgetStatus">En attente de données</span></div>
              <div class="cb-row"><span>Dépenses</span><strong id="cb-pExpenses">0 %</strong></div>
              <div class="cb-bar"><span id="cb-bExpenses" style="width:0%;background:#dc2626"></span></div>
              <div class="cb-row"><span>Projets</span><strong id="cb-pProjects">0 %</strong></div>
              <div class="cb-bar"><span id="cb-bProjects" style="width:0%;background:#1261b5"></span></div>
              <div class="cb-row"><span>Épargne</span><strong id="cb-pSavings">0 %</strong></div>
              <div class="cb-bar"><span id="cb-bSavings" style="width:0%;background:#eab308"></span></div>
              <div class="cb-row"><span>Reste non affecté</span><strong id="cb-mRemaining">${money(0)}</strong></div>
              <p class="cb-muted">Vos saisies sont synchronisées en temps réel avec CAP FIN (Supabase) et converties automatiquement au taux du jour.</p>
            </div>

            <div class="cb-section-title">Alertes</div>
            <div id="cb-alerts" class="cb-card"><div class="cb-empty">Ajoutez vos revenus et dépenses pour voir les alertes.</div></div>

            <div class="cb-section-title">Mes projets</div>
            <div id="cb-projectPreview" class="cb-card"><div class="cb-empty">Aucun projet enregistré.</div></div>
          </section>

          <section id="cb-transactions" class="cb-hidden">
            <div class="cb-section-head">
              <div class="cb-section-title">Ajouter une opération</div>
              <button type="button" class="cb-close-x" data-cb-go="dashboard" aria-label="Fermer et revenir à l’accueil" title="Fermer">×</button>
            </div>
            <div class="cb-card">
              <form id="cb-transactionForm" class="cb-form">
                <div>
                  <label for="cb-type">Type</label>
                  <select id="cb-type">
                    <option value="Revenu">Revenu</option>
                    <option value="Dépense">Dépense</option>
                    <option value="Épargne">Épargne</option>
                    <option value="Projet">Contribution à un projet</option>
                  </select>
                </div>
                <div>
                  <label for="cb-currency">Devise</label>
                  <select id="cb-currency">
                    <option value="USD" ${displayCur === 'USD' ? 'selected' : ''}>$ (USD)</option>
                    <option value="CDF" ${displayCur === 'CDF' ? 'selected' : ''}>FC (Franc congolais)</option>
                    <option value="EUR" ${displayCur === 'EUR' ? 'selected' : ''}>€ (Euro)</option>
                  </select>
                </div>
                <div>
                  <label for="cb-amount">Montant</label>
                  <input id="cb-amount" type="number" min="0.01" step="0.01" required placeholder="${displayCur === 'CDF' ? 'Ex. 50000' : 'Ex. 150'}">
                </div>
                <div>
                  <label for="cb-date">Date</label>
                  <input id="cb-date" type="date" required value="${todayStr}">
                </div>
                <div class="cb-full">
                  <label for="cb-category">Catégorie</label>
                  <select id="cb-category">
                    <option>Salaire</option>
                    <option>Activité secondaire</option>
                    <option>Vente</option>
                    <option>Prime</option>
                    <option>Autre revenu</option>
                  </select>
                </div>
                <div class="cb-full">
                  <label for="cb-label">Libellé</label>
                  <input id="cb-label" required placeholder="Ex. Salaire, loyer, alimentation…">
                </div>
                <div class="cb-full">
                  <button type="submit" class="cb-btn">${ico('plus')} Enregistrer l’opération</button>
                </div>
              </form>
            </div>

            <div class="cb-section-title">Opérations du mois</div>
            <div class="cb-filters">
              <input id="cb-search" type="search" placeholder="Rechercher un libellé ou catégorie…">
              <select id="cb-filterType" aria-label="Filtrer par type">
                <option value="ALL">Tous les types</option>
                <option value="Revenu">Revenus</option>
                <option value="Dépense">Dépenses</option>
                <option value="Projet">Projets</option>
                <option value="Épargne">Épargne</option>
              </select>
              <select id="cb-filterCur" aria-label="Filtrer par devise">
                <option value="ALL">Toutes devises</option>
                <option value="USD">$ (USD)</option>
                <option value="CDF">FC (CDF)</option>
                <option value="EUR">€ (EUR)</option>
              </select>
            </div>
            <div class="cb-card" id="cb-transactionList"></div>
          </section>

          <section id="cb-projects" class="cb-hidden">
            <div class="cb-section-head">
              <div class="cb-section-title">Créer un projet</div>
              <button type="button" class="cb-close-x" data-cb-go="dashboard" aria-label="Fermer et revenir à l’accueil" title="Fermer">×</button>
            </div>
            <div class="cb-card">
              <form id="cb-projectForm" class="cb-form">
                <div class="cb-full">
                  <label for="cb-projectName">Nom du projet</label>
                  <input id="cb-projectName" required placeholder="Ex. Fonds d’urgence, formation…">
                </div>
                <div>
                  <label for="cb-target">Montant cible (${curLabel})</label>
                  <input id="cb-target" type="number" min="1" step="0.01" required>
                </div>
                <div>
                  <label for="cb-saved">Déjà épargné (${curLabel})</label>
                  <input id="cb-saved" type="number" min="0" step="0.01" value="0" required>
                </div>
                <div>
                  <label for="cb-deadline">Échéance</label>
                  <input id="cb-deadline" type="date">
                </div>
                <div>
                  <label for="cb-priority">Priorité</label>
                  <select id="cb-priority">
                    <option value="Moyenne">Normale</option>
                    <option value="Haute">Haute</option>
                    <option value="Basse">Basse</option>
                  </select>
                </div>
                <div class="cb-full">
                  <button type="submit" class="cb-btn">${ico('plus')} Ajouter le projet</button>
                </div>
              </form>
            </div>
            <div class="cb-section-title">Mes projets (synchronisés avec CAP FIN)</div>
            <div class="cb-card" id="cb-projectList"></div>
          </section>

          <section id="cb-forecast" class="cb-hidden">
            <div class="cb-row" style="margin-top:12px">
              <div class="cb-section-title" style="margin:0">Prévisions du mois (${curLabel})</div>
              <button type="button" class="cb-smallbtn" id="cb-copyPrevForecast">Reprendre mois précédent</button>
            </div>
            <div class="cb-card" style="margin-top:9px">
              <div class="cb-muted" style="margin-bottom:10px">Définissez ce que vous prévoyez en <strong>${curLabel}</strong> avant de suivre le réel.</div>
              <form id="cb-forecastForm" class="cb-form">
                <div><label for="cb-fIncome">Revenus prévus (${curLabel})</label><input id="cb-fIncome" type="number" min="0" step="0.01" placeholder="${displayCur === 'CDF' ? 'Ex. 1500000' : 'Ex. 1000'}"></div>
                <div><label for="cb-fExpense">Dépenses prévues (${curLabel})</label><input id="cb-fExpense" type="number" min="0" step="0.01" placeholder="${displayCur === 'CDF' ? 'Ex. 900000' : 'Ex. 650'}"></div>
                <div><label for="cb-fProject">Projets prévus (${curLabel})</label><input id="cb-fProject" type="number" min="0" step="0.01" placeholder="${displayCur === 'CDF' ? 'Ex. 200000' : 'Ex. 150'}"></div>
                <div><label for="cb-fSaving">Épargne prévue (${curLabel})</label><input id="cb-fSaving" type="number" min="0" step="0.01" placeholder="${displayCur === 'CDF' ? 'Ex. 400000' : 'Ex. 200'}"></div>
                <div id="cb-forecastRules" class="cb-muted cb-rules-box cb-full"></div>
                <div class="cb-full"><button type="submit" class="cb-btn">Enregistrer mes prévisions</button></div>
              </form>
            </div>
            <div class="cb-grid" id="cb-forecastCards"></div>
            <div class="cb-section-title">Prévu vs réel</div>
            <div class="cb-card" id="cb-forecastComparison"></div>
          </section>

          <section id="cb-reports" class="cb-hidden">
            <div class="cb-section-title">Rapport du mois (${curLabel})</div>
            <div class="cb-card" id="cb-reportContent"></div>
            <div class="cb-btn-row">
              <button type="button" class="cb-btn secondary" id="cb-printBtn">${ico('print')} Imprimer / PDF</button>
              <button type="button" class="cb-btn" id="cb-shareBtn">${ico('copy')} Copier le bilan (WhatsApp)</button>
            </div>
            <div class="cb-section-title">Sauvegarde & Import DOXTEHAD</div>
            <div class="cb-card">
              <p class="cb-muted">Vos opérations et projets sont déjà sauvegardés dans le cloud Supabase. Vous pouvez aussi exporter une copie JSON ou importer un ancien carnet DOXTEHAD.</p>
              <div class="cb-btn-row">
                <button class="cb-btn" type="button" id="cb-exportBtn">${ico('download')} Exporter JSON</button>
                <button class="cb-btn secondary" type="button" id="cb-importBtn">${ico('upload')} Importer JSON</button>
              </div>
              <input id="cb-backupFile" type="file" accept="application/json,.json" hidden>
              <p id="cb-backupStatus" class="cb-muted" aria-live="polite"></p>
            </div>
          </section>
        </main>

        <nav class="cb-nav" aria-label="Navigation Carnet de Budget">
          <button type="button" class="active" data-cb-page="dashboard">${ico('home')}<span>Accueil</span></button>
          <button type="button" data-cb-page="transactions">${ico('plus')}<span>Opérations</span></button>
          <button type="button" data-cb-page="projects">${ico('target')}<span>Projets</span></button>
          <button type="button" data-cb-page="reports">${ico('chart')}<span>Rapports</span></button>
          <button type="button" data-cb-page="forecast">${ico('forecast')}<span>Prévisions</span></button>
        </nav>
      </div>`;

    const appEl = container.querySelector('#cb-app');
    const byId = (id) => appEl.querySelector(`#${id}`);
    const month = () => byId('cb-month').value || monthNow;
    const monthOps = () => (S.operations || []).filter((o) => o.type !== 'Transfert' && String(o.date || '').slice(0, 7) === month());

    function totals() {
      const t = monthOps();
      const sumType = (type) => t.filter((x) => x.type === type).reduce((s, x) => s + toDisplay(x.amount, x.currency), 0);
      const income = sumType('Revenu');
      const expenses = sumType('Dépense');
      const projects = sumType('Projet');
      const manualSavings = sumType('Épargne');
      const remaining = Math.max(0, income - expenses - projects - manualSavings);
      const savings = manualSavings + remaining;
      return { income, expenses, projects, manualSavings, savings, remaining: 0, autoSavings: remaining, t };
    }

    function switchPage(page) {
      activePage = page;
      appEl.querySelectorAll('.cb-nav button').forEach((b) => b.classList.toggle('active', b.dataset.cbPage === page));
      ['dashboard', 'transactions', 'projects', 'reports', 'forecast'].forEach((id) => {
        byId(`cb-${id}`).classList.toggle('cb-hidden', id !== page);
      });
      byId('cb-pageTitle').textContent = PAGE_TITLES[page] || 'Tableau de bord';
      if (page === 'reports') renderCharts(totals());
      if (page === 'forecast') renderForecast();
      window.scrollTo(0, 0);
    }

    function projectHTML(p) {
      const savedUsd = projectSavedAmount(p);
      const targetUsd = Number(p.target) || 0;
      const savedDisp = toDisplay(savedUsd, 'USD');
      const targetDisp = toDisplay(targetUsd, 'USD');
      const progress = Math.min(100, targetUsd ? Math.round((savedUsd / targetUsd) * 100) : 0);
      return `<div class="cb-item">
        <div class="cb-row"><strong>${esc(p.title)}</strong><span class="cb-pill">${progress}%</span></div>
        <div class="cb-muted">${money(savedDisp)} sur ${money(targetDisp)} · Priorité : ${esc(p.priority || 'Moyenne')}</div>
        <div class="cb-bar"><span style="width:${progress}%"></span></div>
        <div class="cb-row">
          <span class="cb-muted">Reste : ${money(Math.max(0, targetDisp - savedDisp))}${p.deadline ? ' · Échéance : ' + esc(p.deadline) : ''}</span>
          <button type="button" class="cb-smallbtn" data-cb-action="add-contribution" data-id="${esc(p.id)}">Ajouter</button>
        </div>
      </div>`;
    }

    function chartSetup(canvas) {
      if (!canvas) return null;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(280, rect.width);
      const h = Math.max(220, rect.height);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return { ctx, w, h };
    }

    function drawDonut(id, items, legendId) {
      const c = byId(id);
      const setup = chartSetup(c);
      if (!setup) return;
      const { ctx, w, h } = setup;
      const total = items.reduce((s, x) => s + x.value, 0);
      const cx = w / 2;
      const cy = h / 2 - 5;
      const r = Math.min(w, h) * 0.31;
      const inner = r * 0.58;
      let start = -Math.PI / 2;
      items.forEach((it) => {
        const a = total ? (it.value / total) * Math.PI * 2 : 0;
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, start + a);
        ctx.arc(cx, cy, inner, start + a, start, true);
        ctx.closePath();
        ctx.fillStyle = it.color;
        ctx.fill();
        start += a;
      });
      ctx.fillStyle = isDark ? '#e6edf6' : '#172b4d';
      ctx.textAlign = 'center';
      ctx.font = '800 15px system-ui';
      ctx.fillText(money(total), cx, cy + 2);
      ctx.font = '11px system-ui';
      ctx.fillStyle = isDark ? '#98a9be' : '#687891';
      ctx.fillText('Total', cx, cy + 20);
      byId(legendId).innerHTML = items.length
        ? items
            .map(
              (it) =>
                `<div class="cb-legend-item"><span class="cb-legend-dot" style="background:${it.color}"></span><span>${esc(it.label)} · ${money(it.value)} (${total ? Math.round((it.value / total) * 100) : 0}%)</span></div>`
            )
            .join('')
        : '<span class="cb-muted">Aucune donnée.</span>';
    }

    function drawAllocation(id, items, legendId) {
      const c = byId(id);
      const setup = chartSetup(c);
      if (!setup) return;
      const { ctx, w, h } = setup;
      const max = Math.max(...items.map((x) => x.value), 1);
      const left = 42;
      const right = 14;
      const top = 20;
      const bottom = 45;
      const plotH = h - top - bottom;
      const barW = Math.min(58, ((w - left - right) / items.length) * 0.55);
      const gap = (w - left - right) / items.length;
      items.forEach((it, i) => {
        const x = left + i * gap + gap / 2 - barW / 2;
        const bh = (it.value / max) * plotH;
        const y = top + plotH - bh;
        ctx.fillStyle = it.color;
        ctx.fillRect(x, y, barW, bh);
        ctx.fillStyle = isDark ? '#98a9be' : '#687891';
        ctx.font = '11px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(it.label, x + barW / 2, h - 24);
        ctx.fillStyle = isDark ? '#e6edf6' : '#172b4d';
        ctx.font = '700 10px system-ui';
        ctx.fillText(money(it.value), x + barW / 2, Math.max(13, y - 6));
      });
      ctx.strokeStyle = isDark ? '#2d3f57' : '#dfe6ef';
      ctx.beginPath();
      ctx.moveTo(left, top + plotH + 0.5);
      ctx.lineTo(w - right, top + plotH + 0.5);
      ctx.stroke();
      byId(legendId).innerHTML = items
        .map((it) => `<div class="cb-legend-item"><span class="cb-legend-dot" style="background:${it.color}"></span><span>${esc(it.label)}</span></div>`)
        .join('');
    }

    function drawEvolution(id, series) {
      const c = byId(id);
      const setup = chartSetup(c);
      if (!setup) return;
      const { ctx, w, h } = setup;
      const left = displayCur === 'CDF' ? 76 : 58;
      const right = 18;
      const top = 28;
      const bottom = 54;
      const plotW = w - left - right;
      const plotH = h - top - bottom;
      const n = series[0].values.length;
      const maxVal = Math.max(...series.flatMap((s) => s.values), 1);
      const roundUnit = displayCur === 'CDF' ? 50000 : 50;
      let step = Math.ceil(maxVal / 5 / roundUnit) * roundUnit;
      if (step < roundUnit) step = roundUnit;
      const axisMax = Math.max(step * 5, Math.ceil(maxVal / step) * step);
      ctx.font = '10px system-ui';
      ctx.lineWidth = 1;
      for (let j = 0; j <= 5; j++) {
        const value = (axisMax * j) / 5;
        const y = top + plotH - (j * plotH) / 5;
        ctx.strokeStyle = isDark ? '#2a3c54' : '#e3e9f1';
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(w - right, y);
        ctx.stroke();
        ctx.fillStyle = isDark ? '#98a9be' : '#687891';
        ctx.textAlign = 'right';
        ctx.fillText(money(value), left - 8, y + 3);
      }
      const colors = ['#2b82e6', '#e05252', '#f5c542', '#1ea874'];
      series.forEach((ser, k) => {
        ctx.strokeStyle = colors[k];
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ser.values.forEach((v, i) => {
          const x = left + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
          const y = top + plotH - (v / axisMax) * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ser.values.forEach((v, i) => {
          const x = left + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
          const y = top + plotH - (v / axisMax) * plotH;
          ctx.fillStyle = colors[k];
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = isDark ? '#e6edf6' : '#172b4d';
          ctx.font = '700 9px system-ui';
          ctx.textAlign = 'center';
          ctx.fillText(money(v), x, y - 8);
        });
      });
      ctx.textAlign = 'center';
      ctx.font = '10px system-ui';
      series[0].labels.forEach((lab, i) => {
        const x = left + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
        ctx.fillStyle = isDark ? '#98a9be' : '#687891';
        ctx.fillText(lab, x, h - 20);
      });
      byId('cb-legendEvolution').innerHTML = [
        ['Revenus', colors[0]],
        ['Dépenses', colors[1]],
        ['Projets', colors[2]],
        ['Épargne', colors[3]]
      ]
        .map((x) => `<div class="cb-legend-item"><span class="cb-legend-dot" style="background:${x[1]}"></span><span>${x[0]}</span></div>`)
        .join('');
      c.onclick = function (ev) {
        const rect = c.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const idx = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((px - left) / (plotW / (n - 1)))));
        const d = series[0].details[idx];
        if (d) {
          toast(`${d.label} — Rev : ${money(d.income)} · Dép : ${money(d.expense)} · Ép : ${money(d.saving)}`, 'success');
        }
      };
    }

    function renderCharts(x) {
      const cats = {};
      x.t.filter((t) => t.type === 'Dépense').forEach((t) => (cats[t.category || 'Autre'] = (cats[t.category || 'Autre'] || 0) + toDisplay(t.amount, t.currency)));
      const palette = ['#1261b5', '#16845b', '#dba91d', '#c33c3c', '#7b61a8', '#e07a5f', '#4c956c', '#577590'];
      const expenseItems = Object.entries(cats)
        .sort((a, b) => b[1] - a[1])
        .map(([label, value], i) => ({ label, value, color: palette[i % palette.length] }));
      drawDonut('cb-chartExpenses', expenseItems, 'cb-legendExpenses');
      const alloc = [
        { label: 'Dépenses', value: x.expenses, color: '#c33c3c' },
        { label: 'Épargne', value: x.savings, color: '#16845b' },
        { label: 'Projets', value: x.projects, color: '#dba91d' }
      ];
      drawAllocation('cb-chartAllocation', alloc, 'cb-legendAllocation');
      const months = [];
      const baseDate = new Date(month() + '-01T00:00:00');
      for (let i = 5; i >= 0; i--) {
        const d = new Date(baseDate);
        d.setMonth(d.getMonth() - i);
        months.push(d.toISOString().slice(0, 7));
      }
      const seriesData = months.map((m) => {
        const t = (S.operations || []).filter((z) => z.type !== 'Transfert' && String(z.date || '').slice(0, 7) === m);
        const sumM = (type) => t.filter((z) => z.type === type).reduce((s, z) => s + toDisplay(z.amount, z.currency), 0);
        const income = sumM('Revenu');
        const expense = sumM('Dépense');
        const project = sumM('Projet');
        const manual = sumM('Épargne');
        const auto = Math.max(0, income - expense - project - manual);
        return { income, expense, project, saving: manual + auto };
      });
      const labels = months.map((m) => {
        const d = new Date(m + '-01T00:00:00');
        return d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }).replace(/^./, (c) => c.toUpperCase());
      });
      const details = seriesData.map((z, i) => ({ label: labels[i], ...z }));
      drawEvolution('cb-chartEvolution', [
        { labels, values: seriesData.map((z) => z.income), details },
        { labels, values: seriesData.map((z) => z.expense), details },
        { labels, values: seriesData.map((z) => z.project), details },
        { labels, values: seriesData.map((z) => z.saving), details }
      ]);
    }

    function renderTransactions(list) {
      const q = filterState.q.trim().toLowerCase();
      const filtered = list.filter((t) => {
        if (filterState.type !== 'ALL' && t.type !== filterState.type) return false;
        if (filterState.currency !== 'ALL' && (t.currency || 'USD') !== filterState.currency) return false;
        if (q && !`${t.description || ''} ${t.category || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });
      byId('cb-transactionList').innerHTML = filtered.length
        ? filtered
            .slice()
            .reverse()
            .map((t) => {
              const tCur = t.currency || 'USD';
              const sign = t.type === 'Dépense' ? '−' : t.type === 'Projet' || t.type === 'Épargne' ? '↗' : '+';
              const equiv = tCur !== displayCur ? `<div class="cb-muted">≈ ${money(toDisplay(t.amount, tCur))}</div>` : '';
              return `<div class="cb-item cb-row">
                  <div>
                    <strong>${esc(t.description || t.category || t.type)}</strong>
                    <div class="cb-muted">${esc(t.date)} · ${esc(t.category || t.type)} · ${curSymbol(tCur)}</div>
                  </div>
                  <div style="text-align:right">
                    <strong>${sign}${formatCur(t.amount, tCur)}</strong>${equiv}
                    <div class="cb-item-actions">
                      <button type="button" class="cb-smallbtn" data-cb-action="edit-tx" data-id="${esc(t.id)}" aria-label="Modifier">${ico('edit')}</button>
                      <button type="button" class="cb-smallbtn danger" data-cb-action="delete-tx" data-id="${esc(t.id)}" aria-label="Supprimer">${ico('trash')}</button>
                    </div>
                  </div>
                </div>`;
            })
            .join('')
        : '<div class="cb-empty">Aucune opération correspondante pour ce mois.</div>';
    }

    function render() {
      const x = totals();
      const onboardDismissed = sessionStorage.getItem('cb-onboard-closed') === '1';
      byId('cb-onboarding').classList.toggle('cb-hidden', x.t.length > 0 || onboardDismissed);
      byId('cb-mIncome').textContent = money(x.income);
      byId('cb-mExpenses').textContent = money(x.expenses);
      byId('cb-mProjects').textContent = money(x.projects);
      byId('cb-mSavings').textContent = money(x.savings);
      byId('cb-mRemaining').textContent = money(x.remaining);

      const balMap = F.balances(S.accounts || [], S.operations || [], rates);
      const caissesEl = byId('cb-caisses');
      if (caissesEl) {
        const curCards = [
          { code: 'USD', label: 'Caisse Dollars ($)' },
          { code: 'CDF', label: 'Caisse Francs (FC)' },
          { code: 'EUR', label: 'Caisse Euros (€)' }
        ];
        caissesEl.innerHTML = curCards
          .map(({ code, label }) => {
            const sum = (S.accounts || [])
              .filter((a) => !a.archived && a.currency === code)
              .reduce((s, a) => s + (Number(balMap[a.id]) || 0), 0);
            const equiv = code !== displayCur ? `<div class="cb-muted">≈ ${money(toDisplay(sum, code))}</div>` : '<div class="cb-muted">Devise affichée</div>';
            return `<div class="cb-card cb-metric"><small>${label}</small><strong>${formatCur(sum, code)}</strong>${equiv}</div>`;
          })
          .join('');
      }

      const ep = pct(x.expenses, x.income);
      const pp = pct(x.projects, x.income);
      const sp = pct(x.savings, x.income);
      byId('cb-pExpenses').textContent = ep + ' %';
      byId('cb-pProjects').textContent = pp + ' %';
      byId('cb-pSavings').textContent = sp + ' %';

      const expenseTarget = x.income * (rules.depensesMax / 100);
      const projectTarget = x.income * (rules.projetsMax / 100);
      const savingTarget = x.income * (rules.epargneMin / 100);
      byId('cb-gExpenseTarget').textContent = money(expenseTarget);
      byId('cb-gProjectTarget').textContent = money(projectTarget);
      byId('cb-gSavingTarget').textContent = money(savingTarget);

      const em = byId('cb-gExpenseMessage');
      const projMsg = byId('cb-gProjectMessage');
      const sm = byId('cb-gSavingMessage');
      em.className = 'cb-guide-message ' + (!x.income ? 'neutral' : ep > rules.depensesMax ? 'danger' : 'ok');
      em.textContent = !x.income
        ? 'Ajoutez vos revenus pour calculer votre repère.'
        : ep > rules.depensesMax
          ? `Vous avez dépassé la norme de ${money(expenseTarget)} de ${money(x.expenses - expenseTarget)}.`
          : `Il vous reste ${money(expenseTarget - x.expenses)} avant la limite de ${rules.depensesMax} %.`;
      projMsg.className = 'cb-guide-message ' + (!x.income ? 'neutral' : pp > rules.projetsMax ? 'danger' : 'ok');
      projMsg.textContent = !x.income
        ? 'Ajoutez vos revenus pour calculer votre repère.'
        : pp > rules.projetsMax
          ? `Vous avez dépassé le repère de ${money(projectTarget)} de ${money(x.projects - projectTarget)}.`
          : `Il vous reste ${money(projectTarget - x.projects)} avant le repère de ${rules.projetsMax} %.`;
      sm.className = 'cb-guide-message ' + (!x.income ? 'neutral' : sp < rules.epargneMin ? 'warn' : 'ok');
      sm.textContent = !x.income
        ? 'Ajoutez vos revenus pour calculer votre objectif.'
        : sp < rules.epargneMin
          ? `Il vous manque ${money(savingTarget - x.savings)} pour atteindre l’objectif de ${rules.epargneMin} %.`
          : `Objectif de ${rules.epargneMin} % atteint (+${money(x.savings - savingTarget)}).`;

      byId('cb-bExpenses').style.width = Math.min(ep, 100) + '%';
      byId('cb-bProjects').style.width = Math.min(pp, 100) + '%';
      byId('cb-bSavings').style.width = Math.min(sp, 100) + '%';
      byId('cb-budgetStatus').textContent = x.income
        ? ep > rules.depensesMax
          ? 'Dépenses à corriger'
          : ep >= rules.depensesMax - 5
            ? 'Attention'
            : 'Budget suivi'
        : 'En attente de données';

      const alerts = [];
      const rent = x.t
        .filter((t) => t.type === 'Dépense' && (/loyer|location/i.test(t.description || '') || /loyer|location/i.test(t.category || '')))
        .reduce((s, t) => s + toDisplay(t.amount, t.currency), 0);
      if (x.income && rent / x.income > 0.3) {
        alerts.push(['red', 'ALERTE LOYER', `Votre loyer représente ${pct(rent, x.income)} % des revenus (seuil 30 % dépassé).`]);
      }
      if (x.income && ep > rules.depensesMax) {
        alerts.push(['red', 'ALERTE BUDGET', `Vos dépenses représentent ${ep} % des revenus (limite : ${rules.depensesMax} %).`]);
      } else if (x.income && ep >= rules.depensesMax - 5) {
        alerts.push(['orange', 'ATTENTION BUDGET', `Vos dépenses approchent de la limite de ${rules.depensesMax} % (${ep} %).`]);
      }
      if (x.income && sp < rules.epargneMin) {
        alerts.push(['orange', 'ÉPARGNE À RENFORCER', `Votre épargne est à ${sp} % (objectif : au moins ${rules.epargneMin} %).`]);
      }
      if (x.income && pp > rules.projetsMax) {
        alerts.push(['red', 'PROJETS AU-DESSUS DU REPÈRE', `Les contributions projets sont à ${pp} % (repère : ${rules.projetsMax} % max).`]);
      }
      if (!alerts.length) {
        alerts.push(['green', 'SITUATION NORMALE', 'Continuez à enregistrer vos revenus, dépenses, épargne et projets.']);
      }
      byId('cb-alerts').innerHTML = alerts.map((a) => `<div class="cb-alert ${a[0]}"><strong>${a[1]}</strong><br>${a[2]}</div>`).join('');

      const ps = S.projects || [];
      byId('cb-projectPreview').innerHTML = ps.length
        ? ps.slice(0, 3).map(projectHTML).join('')
        : '<div class="cb-empty">Aucun projet enregistré. Ajoutez un objectif financier.</div>';

      renderTransactions(x.t);
      byId('cb-projectList').innerHTML = ps.length ? ps.map(projectHTML).join('') : '<div class="cb-empty">Aucun projet créé.</div>';

      const cats = {};
      x.t.filter((t) => t.type === 'Dépense').forEach((t) => (cats[t.category || 'Autre'] = (cats[t.category || 'Autre'] || 0) + toDisplay(t.amount, t.currency)));
      const catRows =
        Object.entries(cats)
          .sort((a, b) => b[1] - a[1])
          .map(([c, v]) => `<div class="cb-item cb-row"><span>${esc(c)}</span><strong>${money(v)} (${pct(v, x.income)} %)</strong></div>`)
          .join('') || '<div class="cb-empty">Aucune dépense enregistrée.</div>';
      const previous = new Date(month() + '-01T00:00:00');
      previous.setMonth(previous.getMonth() - 1);
      const pm = previous.toISOString().slice(0, 7);
      const prev = (S.operations || []).filter((t) => t.type !== 'Transfert' && String(t.date || '').slice(0, 7) === pm);
      const prevSum = (type) => prev.filter((t) => t.type === type).reduce((s, t) => s + toDisplay(t.amount, t.currency), 0);
      const prevIncome = prevSum('Revenu');
      const prevExp = prevSum('Dépense');
      const prevSav = prevSum('Épargne');
      const compare = `<div class="cb-item cb-row">Revenus : ${prevIncome ? money(prevIncome) : '—'} → <strong>${money(x.income)}</strong></div>
        <div class="cb-item cb-row">Dépenses : ${prevIncome ? money(prevExp) : '—'} → <strong>${money(x.expenses)}</strong></div>
        <div class="cb-item cb-row">Épargne : ${prevIncome ? money(prevSav) : '—'} → <strong>${money(x.savings)}</strong></div>`;
      const bilan = x.income
        ? ep > rules.depensesMax
          ? `Les dépenses dépassent le repère de ${rules.depensesMax} %.`
          : ep >= rules.depensesMax - 5
            ? `Les dépenses approchent de la limite de ${rules.depensesMax} %.`
            : `Les dépenses restent dans le repère de ${rules.depensesMax} %.`
        : 'Ajoutez vos revenus pour obtenir un bilan.';
      const conseils = x.income
        ? sp < rules.epargneMin
          ? `Renforcer l’épargne pour atteindre au moins ${rules.epargneMin} % des revenus.`
          : ep > rules.depensesMax
            ? `Réduire ou reporter certaines dépenses pour revenir sous ${rules.depensesMax} %.`
            : 'Maintenir la discipline actuelle et poursuivre vos objectifs d’épargne et de projets.'
        : 'Commencez par enregistrer vos revenus du mois.';

      byId('cb-reportContent').innerHTML = `
        <h3>1. Vue financière du mois</h3>
        <div class="cb-item cb-row">Revenus <strong>${money(x.income)}</strong></div>
        <div class="cb-item cb-row">Dépenses <strong>${money(x.expenses)} (${ep} %)</strong></div>
        <div class="cb-item cb-row">Épargne <strong>${money(x.savings)} (${sp} %)</strong></div>
        <div class="cb-item cb-row">Projets <strong>${money(x.projects)} (${pp} %)</strong></div>
        <div class="cb-item cb-row">Épargne automatique du solde <strong>${money(x.autoSavings)}</strong></div>
        <h3>2. Où est parti l’argent ?</h3>${catRows}
        <h3>3. Analyse du comportement financier</h3>
        <p>${bilan}</p>
        <p>Votre épargne représente <strong>${sp} %</strong> des revenus et vos projets <strong>${pp} %</strong>.</p>
        <h3>4. Épargne & projets</h3>
        <div class="cb-item cb-row">Épargne du mois <strong>${money(x.savings)}</strong></div>
        <div class="cb-item cb-row">Nombre de projets <strong>${ps.length}</strong></div>
        ${ps.length ? ps.slice(0, 5).map(projectHTML).join('') : '<div class="cb-empty">Aucun projet enregistré.</div>'}
        <h3>5. Bilan du mois & évolution</h3>
        <div>${compare}</div>
        <p><strong>Pour le mois suivant :</strong> ${conseils}</p>
        <div class="cb-chart-card"><h3>Graphique 1 — Répartition des dépenses</h3><div class="cb-chart-wrap"><canvas id="cb-chartExpenses"></canvas></div><div id="cb-legendExpenses" class="cb-chart-legend"></div></div>
        <div class="cb-chart-card"><h3>Graphique 2 — Utilisation des revenus</h3><div class="cb-chart-wrap"><canvas id="cb-chartAllocation"></canvas></div><div id="cb-legendAllocation" class="cb-chart-legend"></div></div>
        <div class="cb-chart-card"><h3>Graphique 3 — Évolution sur 6 mois (${curLabel})</h3><div class="cb-chart-wrap tall"><canvas id="cb-chartEvolution"></canvas></div><div class="cb-chart-legend" id="cb-legendEvolution"></div><div class="cb-chart-note">Touchez un mois pour afficher ses totaux.</div></div>`;
      if (activePage === 'reports') renderCharts(x);
    }

    function currentForecast() {
      const raw = forecasts[month()] || { income: 0, expense: 0, project: 0, saving: 0, currency: displayCur };
      const fCur = raw.currency || 'USD';
      return {
        income: toDisplay(raw.income || 0, fCur),
        expense: toDisplay(raw.expense || 0, fCur),
        project: toDisplay(raw.project || 0, fCur),
        saving: toDisplay(raw.saving || 0, fCur)
      };
    }

    function renderForecastRules() {
      const income = Number(byId('cb-fIncome').value) || 0;
      byId('cb-forecastRules').innerHTML = income
        ? `Repères automatiques pour ${money(income)} de revenus : <b>Dépenses ≤ ${money(income * (rules.depensesMax / 100))}</b> (${rules.depensesMax}%), <b>Projets ≤ ${money(income * (rules.projetsMax / 100))}</b> (${rules.projetsMax}%), <b>Épargne ≥ ${money(income * (rules.epargneMin / 100))}</b> (${rules.epargneMin}%).`
        : '';
    }

    function renderForecast() {
      const f = currentForecast();
      const x = totals();
      const roundInput = (v) => (displayCur === 'CDF' ? Math.round(v) : Math.round(v * 100) / 100);
      const items = [
        ['Revenus', f.income, x.income],
        ['Dépenses', f.expense, x.expenses],
        ['Projets', f.project, x.projects],
        ['Épargne', f.saving, x.savings]
      ];
      ['cb-fIncome', 'cb-fExpense', 'cb-fProject', 'cb-fSaving'].forEach((id, i) => {
        byId(id).value = items[i][1] ? roundInput(items[i][1]) : '';
      });
      renderForecastRules();
      byId('cb-forecastCards').innerHTML = items
        .map(
          (it) =>
            `<div class="cb-card cb-metric"><small>${it[0]} prévus</small><strong>${money(it[1])}</strong><div class="cb-muted" style="margin-top:6px">Réel : ${money(it[2])}</div></div>`
        )
        .join('');
      byId('cb-forecastComparison').innerHTML =
        items
          .map((it) => {
            const diff = it[2] - it[1];
            const label = diff > 0 ? 'Dépassement' : diff < 0 ? 'Reste' : 'À jour';
            return `<div class="cb-item"><div class="cb-row"><strong>${it[0]}</strong><span class="cb-pill">${label}</span></div><div class="cb-row"><span>Prévu : ${money(it[1])}</span><span>Réel : ${money(it[2])}</span></div><div class="cb-muted">${diff > 0 ? `Dépassé de ${money(diff)}` : diff < 0 ? `Il reste ${money(-diff)} sur la prévision` : 'Prévision atteinte.'}</div></div>`;
          })
          .join('') || '<div class="cb-empty">Enregistrez vos prévisions pour commencer.</div>';
    }

    function openEditTxModal(t) {
      const tCur = t.currency || 'USD';
      openModal(
        `<div class="modal-card small">
          <div class="modal-head"><h2>Modifier l’opération</h2><button class="icon-btn" data-action="close-modal" aria-label="Fermer">✕</button></div>
          <form class="stack" id="cb-editTxForm">
            <label class="field"><span>Libellé</span><input class="input" name="description" value="${esc(t.description || '')}" required></label>
            <label class="field"><span>Montant (${curSymbol(tCur)})</span><input class="input" type="number" name="amount" min="0.01" step="0.01" value="${esc(t.amount)}" required></label>
            <label class="field"><span>Devise</span>
              <select class="select" name="currency">
                <option value="USD" ${tCur === 'USD' ? 'selected' : ''}>$ (USD)</option>
                <option value="CDF" ${tCur === 'CDF' ? 'selected' : ''}>FC (Franc congolais)</option>
                <option value="EUR" ${tCur === 'EUR' ? 'selected' : ''}>€ (Euro)</option>
              </select>
            </label>
            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" data-action="close-modal">Annuler</button>
              <button type="submit" class="btn">Enregistrer</button>
            </div>
          </form>
        </div>`,
        (wrap) => {
          wrap.querySelector('#cb-editTxForm').addEventListener('submit', (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.currentTarget);
            const amount = Number(fd.get('amount'));
            if (!(amount > 0)) return;
            D.save(
              'operations',
              Object.assign({}, t, {
                description: String(fd.get('description') || '').trim() || t.description,
                amount,
                currency: String(fd.get('currency') || tCur)
              })
            );
            closeModal();
            toast('Opération mise à jour et synchronisée.', 'success');
            render();
            renderForecast();
          });
        }
      );
    }

    function openContributeModal(p) {
      openModal(
        `<div class="modal-card small">
          <div class="modal-head"><h2>Contribuer à ${esc(p.title)}</h2><button class="icon-btn" data-action="close-modal" aria-label="Fermer">✕</button></div>
          <form class="stack" id="cb-contribForm">
            <label class="field"><span>Montant</span><input class="input" type="number" name="amount" min="0.01" step="0.01" required placeholder="${displayCur === 'CDF' ? 'Ex. 25000' : 'Ex. 25'}"></label>
            <label class="field"><span>Devise</span>
              <select class="select" name="currency">
                <option value="USD" ${displayCur === 'USD' ? 'selected' : ''}>$ (USD)</option>
                <option value="CDF" ${displayCur === 'CDF' ? 'selected' : ''}>FC (Franc congolais)</option>
                <option value="EUR" ${displayCur === 'EUR' ? 'selected' : ''}>€ (Euro)</option>
              </select>
            </label>
            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" data-action="close-modal">Annuler</button>
              <button type="submit" class="btn">Ajouter</button>
            </div>
          </form>
        </div>`,
        (wrap) => {
          wrap.querySelector('#cb-contribForm').addEventListener('submit', (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.currentTarget);
            const amount = Number(fd.get('amount'));
            const cur = String(fd.get('currency') || displayCur);
            if (!(amount > 0)) return;
            D.save('operations', {
              id: F.uuid(),
              type: 'Projet',
              category: p.category || 'Projet',
              description: p.title,
              amount,
              currency: cur,
              date: todayStr,
              account_id: pickAccountId(cur),
              project_id: p.id
            });
            closeModal();
            toast(`Contribution ajoutée à « ${p.title} » (${formatCur(amount, cur)}).`, 'success');
            render();
            renderForecast();
          });
        }
      );
    }

    async function importBackupText(text) {
      try {
        const parsed = JSON.parse(text);
        const next = validateBackup(parsed);
        const ok = await confirmBox({
          title: 'Importer une sauvegarde DOXTEHAD',
          message: `Importer ${next.transactions.length} opération(s) et ${next.projects.length} projet(s) dans votre compte Supabase ?`,
          confirm: 'Importer'
        });
        if (!ok) return false;
        next.projects.forEach((p) => {
          D.save('projects', {
            id: F.uuid(),
            title: String(p.title || p.name || 'Projet').slice(0, 120),
            category: p.category || 'Autre',
            priority: ['Haute', 'Moyenne', 'Basse'].includes(p.priority) ? p.priority : 'Moyenne',
            target: Math.max(1, Number(p.target) || 1),
            initial_saved: Math.max(0, Number(p.initial_saved !== undefined ? p.initial_saved : p.saved) || 0),
            deadline: p.deadline || null,
            status: 'En cours'
          });
        });
        next.transactions.forEach((t) => {
          const mappedType = LEGACY_TYPE_MAP[t.type] || t.type;
          const cur = ['USD', 'CDF', 'EUR'].includes(t.currency) ? t.currency : 'USD';
          D.save('operations', {
            id: F.uuid(),
            type: mappedType,
            category: t.category || mappedType,
            description: String(t.description || t.label || '').trim(),
            amount: Number(t.amount),
            currency: cur,
            date: t.date || todayStr,
            account_id: pickAccountId(cur)
          });
        });
        if (next.forecasts) {
          forecasts = Object.assign({}, forecasts, next.forecasts);
          saveForecasts();
        }
        render();
        renderForecast();
        byId('cb-backupStatus').textContent = 'Sauvegarde importée et synchronisée dans Supabase.';
        toast('Import réussi et synchronisé.', 'success');
        return true;
      } catch (e) {
        byId('cb-backupStatus').textContent = 'Import impossible : ' + e.message;
        return false;
      }
    }

    window.importBackupFromNative = function (base64) {
      try {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        importBackupText(new TextDecoder('utf-8').decode(bytes));
      } catch {
        byId('cb-backupStatus').textContent = 'Impossible de lire ce fichier de sauvegarde.';
      }
    };

    appEl.addEventListener('click', async (e) => {
      const closeBtn = e.target.closest('[data-cb-close]');
      if (closeBtn) {
        if (closeBtn.dataset.cbClose === 'onboarding') {
          sessionStorage.setItem('cb-onboard-closed', '1');
          byId('cb-onboarding').classList.add('cb-hidden');
        }
        return;
      }
      const goBtn = e.target.closest('[data-cb-go]');
      if (goBtn) {
        switchPage(goBtn.dataset.cbGo);
        return;
      }
      const navBtn = e.target.closest('[data-cb-page]');
      if (navBtn) {
        switchPage(navBtn.dataset.cbPage);
        return;
      }
      const act = e.target.closest('[data-cb-action]');
      if (!act) return;
      const id = act.dataset.id;
      if (act.dataset.cbAction === 'edit-tx') {
        const t = (S.operations || []).find((x) => x.id === id);
        if (t) openEditTxModal(t);
      } else if (act.dataset.cbAction === 'delete-tx') {
        const t = (S.operations || []).find((x) => x.id === id);
        if (!t) return;
        const ok = await confirmBox({
          title: 'Supprimer cette opération ?',
          message: `${t.description || t.category || t.type} (${formatCur(t.amount, t.currency)})`,
          confirm: 'Supprimer',
          danger: true
        });
        if (!ok) return;
        D.remove('operations', id);
        toast('Opération supprimée.', 'success');
        render();
        renderForecast();
      } else if (act.dataset.cbAction === 'add-contribution') {
        const p = (S.projects || []).find((x) => x.id === id);
        if (p) openContributeModal(p);
      }
    });

    byId('cb-transactionForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const type = byId('cb-type').value;
      const currency = ['USD', 'CDF', 'EUR'].includes(byId('cb-currency').value) ? byId('cb-currency').value : displayCur;
      const amount = Number(byId('cb-amount').value);
      const label = byId('cb-label').value.trim().slice(0, 120);
      const dateVal = byId('cb-date').value;
      if (!(amount > 0 && amount <= 1e12) || !label || !ISO_DATE_RE.test(dateVal)) {
        toast('Vérifiez le montant, la date et le libellé.', 'warning');
        return;
      }
      D.save('operations', {
        id: F.uuid(),
        type,
        currency,
        amount,
        date: dateVal,
        description: label,
        category: String(byId('cb-category').value || type).slice(0, 60),
        account_id: pickAccountId(currency)
      });
      byId('cb-amount').value = '';
      byId('cb-label').value = '';
      toast(`Opération enregistrée (${formatCur(amount, currency)}) et synchronisée.`, 'success');
      render();
      renderForecast();
    });

    byId('cb-projectForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = byId('cb-projectName').value.trim().slice(0, 120);
      const targetVal = Number(byId('cb-target').value);
      const savedVal = Number(byId('cb-saved').value) || 0;
      const deadlineVal = byId('cb-deadline').value;
      if (!title || !(targetVal > 0 && targetVal <= 1e12) || savedVal < 0) {
        toast('Vérifiez le nom et le montant cible du projet.', 'warning');
        return;
      }
      D.save('projects', {
        id: F.uuid(),
        title,
        category: 'Autre',
        priority: ['Haute', 'Moyenne', 'Basse'].includes(byId('cb-priority').value) ? byId('cb-priority').value : 'Moyenne',
        target: F.convert(targetVal, displayCur, 'USD', rates),
        initial_saved: F.convert(savedVal, displayCur, 'USD', rates),
        deadline: deadlineVal && ISO_DATE_RE.test(deadlineVal) ? deadlineVal : null,
        status: 'En cours'
      });
      byId('cb-projectName').value = '';
      byId('cb-target').value = '';
      byId('cb-saved').value = 0;
      toast('Projet créé et synchronisé avec CAP FIN.', 'success');
      render();
    });

    byId('cb-forecastForm').addEventListener('submit', (e) => {
      e.preventDefault();
      forecasts[month()] = {
        currency: displayCur,
        income: Number(byId('cb-fIncome').value) || 0,
        expense: Number(byId('cb-fExpense').value) || 0,
        project: Number(byId('cb-fProject').value) || 0,
        saving: Number(byId('cb-fSaving').value) || 0
      };
      saveForecasts();
      renderForecast();
      toast('Prévisions du mois enregistrées.', 'success');
    });

    byId('cb-copyPrevForecast').addEventListener('click', () => {
      const prev = new Date(month() + '-01T00:00:00');
      prev.setMonth(prev.getMonth() - 1);
      const pm = prev.toISOString().slice(0, 7);
      if (!forecasts[pm]) {
        toast('Aucune prévision trouvée pour le mois précédent.', 'warning');
        return;
      }
      forecasts[month()] = Object.assign({}, forecasts[pm]);
      saveForecasts();
      renderForecast();
      toast('Prévisions du mois précédent reprises.', 'success');
    });

    byId('cb-fIncome').addEventListener('input', renderForecastRules);
    byId('cb-month').addEventListener('change', () => {
      render();
      renderForecast();
    });
    byId('cb-type').addEventListener('change', () => {
      const type = byId('cb-type').value;
      const list = CATEGORIES[type] || CATEGORIES.Revenu;
      byId('cb-category').innerHTML = list.map((x) => `<option>${esc(x)}</option>`).join('');
    });

    byId('cb-search').addEventListener('input', (e) => {
      filterState.q = e.target.value;
      renderTransactions(monthOps());
    });
    byId('cb-filterType').addEventListener('change', (e) => {
      filterState.type = e.target.value;
      renderTransactions(monthOps());
    });
    byId('cb-filterCur').addEventListener('change', (e) => {
      filterState.currency = e.target.value;
      renderTransactions(monthOps());
    });

    byId('cb-printBtn').addEventListener('click', () => window.print());
    byId('cb-shareBtn').addEventListener('click', async () => {
      const x = totals();
      const summary = [
        `📊 Bilan CAP FIN / DOXTEHAD (${month()})`,
        `• Revenus : ${money(x.income)}`,
        `• Dépenses : ${money(x.expenses)} (${pct(x.expenses, x.income)} %)`,
        `• Projets : ${money(x.projects)} (${pct(x.projects, x.income)} %)`,
        `• Épargne : ${money(x.savings)} (${pct(x.savings, x.income)} %)`
      ].join('\n');
      try {
        await navigator.clipboard.writeText(summary);
        toast('Bilan copié ! Tu peux le coller dans WhatsApp ou Notes.', 'success');
      } catch {
        toast('Copie automatique indisponible sur ce navigateur.', 'warning');
      }
    });

    byId('cb-exportBtn').addEventListener('click', () => {
      const payload = JSON.stringify(
        {
          app: 'DOXTEHAD_Carnet_Budget',
          version: 3,
          exportedAt: new Date().toISOString(),
          data: {
            transactions: S.operations || [],
            projects: S.projects || [],
            forecasts
          }
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'DOXTEHAD_sauvegarde_' + todayStr + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      byId('cb-backupStatus').textContent = 'Sauvegarde JSON téléchargée.';
    });

    byId('cb-importBtn').addEventListener('click', () => byId('cb-backupFile').click());
    byId('cb-backupFile').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        await importBackupText(await file.text());
      } catch {
        byId('cb-backupStatus').textContent = 'Impossible de lire ce fichier.';
      }
      e.target.value = '';
    });

    let resizeTimer;
    const onResize = () => {
      if (!appEl.isConnected) {
        window.removeEventListener('resize', onResize);
        return;
      }
      if (activePage !== 'reports') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => renderCharts(totals()), 140);
    };
    window.addEventListener('resize', onResize);

    render();
    renderForecast();
    renderForecastRules();
    if (activePage !== 'dashboard') switchPage(activePage);
    document.title = 'DOXTEHAD · Carnet de Budget';
    return { render, renderForecast };
  }

  window.CapFinCarnet = { mount };
})();
