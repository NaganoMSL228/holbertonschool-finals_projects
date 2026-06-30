// Storage Keys
const STORAGE_KEYS = {
    favorites: 'cf_favorites',
    profile: 'cf_profile',
    history: 'cf_history',
    appointments: 'cf_appointments',
    settings: 'cf_settings'
};

// State Management
const state = {
    favorites: new Set(),
    profile: {},
    history: [],
    appointments: [],
    allJobs: [],
    allSlots: [],
    settings: {
        darkMode: false,
        notifications: true,
        emailReminders: true,
        recommendations: true
    }
};

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function jsString(value) {
    return JSON.stringify(String(value ?? ''));
}

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
    loadLocalData();
    initializeEventListeners();
    loadAllData();
    applyTheme();
});

// Load data from localStorage
function loadLocalData() {
    const favs = localStorage.getItem(STORAGE_KEYS.favorites);
    const profile = localStorage.getItem(STORAGE_KEYS.profile);
    const history = localStorage.getItem(STORAGE_KEYS.history);
    const appointments = localStorage.getItem(STORAGE_KEYS.appointments);
    const settings = localStorage.getItem(STORAGE_KEYS.settings);

    if (favs) state.favorites = new Set(JSON.parse(favs));
    if (profile) state.profile = JSON.parse(profile);
    if (history) state.history = JSON.parse(history);
    if (appointments) state.appointments = JSON.parse(appointments);
    if (settings) state.settings = JSON.parse(settings);
}

// Save data to localStorage
function saveState() {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(Array.from(state.favorites)));
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(state.profile));
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history));
    localStorage.setItem(STORAGE_KEYS.appointments, JSON.stringify(state.appointments));
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(state.settings));
}

// Load all data from API
async function loadAllData() {
    await loadJobs();
    await loadSlots();
    await loadAppointments();
    updateDashboard();
}

async function loadJobs() {
    try {
        const response = await fetch('/api/jobs');
        state.allJobs = await response.json();
    } catch (error) {
        console.error('Error loading jobs:', error);
        showToast('Erreur lors du chargement des offres', 'error');
    }
}

async function loadSlots() {
    try {
        const response = await fetch('/api/slots');
        state.allSlots = await response.json();
    } catch (error) {
        console.error('Error loading slots:', error);
    }
}

async function loadAppointments() {
    try {
        const response = await fetch('/api/appointments');
        state.appointments = await response.json();
    } catch (error) {
        console.error('Error loading appointments:', error);
    }
}

// Initialize Event Listeners
function initializeEventListeners() {
    // Navigation
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            if (e.target.id === 'theme-toggle') {
                toggleTheme();
            } else {
                switchSection(e.target.dataset.section);
            }
        });
    });

    // Section tabs
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const parent = e.target.parentElement;
            parent.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            
            if (e.target.parentElement.parentElement.id === 'appointments') {
                renderAppointments(e.target.dataset.filter);
            }
        });
    });

    // Advanced Search
    document.getElementById('advanced-search')?.addEventListener('submit', (e) => {
        e.preventDefault();
        performAdvancedSearch();
    });

    document.getElementById('clear-filters')?.addEventListener('click', () => {
        document.getElementById('advanced-search').reset();
        performAdvancedSearch();
    });

    document.getElementById('sort-jobs')?.addEventListener('change', performAdvancedSearch);

    // Appointment Form
    document.getElementById('advanced-appointment-form')?.addEventListener('submit', createAppointment);

    // Profile Form
    document.getElementById('profile-form')?.addEventListener('submit', saveProfile);

    // Settings
    document.getElementById('notifications-enabled')?.addEventListener('change', (e) => {
        state.settings.notifications = e.target.checked;
        saveState();
    });

    document.getElementById('email-reminders')?.addEventListener('change', (e) => {
        state.settings.emailReminders = e.target.checked;
        saveState();
    });

    document.getElementById('recommendations')?.addEventListener('change', (e) => {
        state.settings.recommendations = e.target.checked;
        saveState();
    });

    // Export/Import buttons
    document.getElementById('export-btn')?.addEventListener('click', exportToCSV);
    document.getElementById('export-pdf-btn')?.addEventListener('click', exportToPDF);
    document.getElementById('clear-data-btn')?.addEventListener('click', clearAllData);

    // Modal close
    document.querySelector('.modal-close')?.addEventListener('click', closeModal);
}

// Section Switching
function switchSection(sectionId) {
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    
    const section = document.getElementById(sectionId);
    const btn = document.querySelector(`[data-section="${sectionId}"]`);
    
    if (section) section.classList.add('active');
    if (btn) btn.classList.add('active');

    // Render section-specific content
    if (sectionId === 'jobs') {
        performAdvancedSearch();
    } else if (sectionId === 'analytics') {
        renderAnalytics();
    } else if (sectionId === 'favorites') {
        renderFavorites();
    } else if (sectionId === 'profile') {
        renderProfile();
    } else if (sectionId === 'appointments') {
        renderAppointments('all');
        renderSlots();
    }
}

// Dashboard
function updateDashboard() {
    const planned = state.appointments.filter(a => a.status === 'prévu').length;
    const completed = state.appointments.filter(a => a.status === 'terminé').length;

    document.getElementById('stat-total').textContent = state.history.length;
    document.getElementById('stat-planned').textContent = planned;
    document.getElementById('stat-completed').textContent = completed;
    document.getElementById('stat-favorites').textContent = state.favorites.size;

    renderUpcomingAppointments();
    renderTrendingJobs();
}

function renderUpcomingAppointments() {
    const upcoming = state.appointments
        .filter(a => a.status === 'prévu')
        .sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime))
        .slice(0, 3);

    const container = document.getElementById('upcoming-appointments');
    if (!container) return;

    container.innerHTML = upcoming.length ? upcoming.map(a => `
        <li class="job-card">
            <div class="job-info">
                <div class="job-title">${escapeHtml(a.purpose)}</div>
                <p style="color: var(--text-secondary); font-size: 14px;">
                    📅 ${new Date(a.dateTime).toLocaleDateString('fr-FR')} à ${new Date(a.dateTime).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}
                </p>
            </div>
        </li>
    `).join('') : '<p style="text-align: center; color: var(--text-secondary);">Aucun RDV à venir</p>';
}

function renderTrendingJobs() {
    const trending = state.allJobs
        .filter(j => state.favorites.has(j._id))
        .slice(0, 3);

    const container = document.getElementById('trending-jobs');
    if (!container) return;

    container.innerHTML = trending.length ? trending.map(j => `
        <li class="job-card">
            <div class="job-info">
                <div class="job-title">${escapeHtml(j.title)}</div>
                <p>${escapeHtml(j.company)} - ${escapeHtml(j.location)}</p>
            </div>
        </li>
    `).join('') : '<p style="text-align: center; color: var(--text-secondary);">Aucune offre en favoris</p>';
}

// Advanced Search
function performAdvancedSearch() {
    const title = document.getElementById('search-title')?.value || '';
    const company = document.getElementById('search-company')?.value || '';
    const location = document.getElementById('search-location')?.value || '';
    const contract = document.getElementById('filter-contract')?.value || '';
    const sector = document.getElementById('filter-sector')?.value || '';
    const experience = document.getElementById('filter-experience')?.value || '';
    const salaryMin = parseInt(document.getElementById('filter-salary-min')?.value) || 0;
    const salaryMax = parseInt(document.getElementById('filter-salary-max')?.value) || 999999;

    let results = state.allJobs.filter(job => {
        const salaryRange = extractSalaryRange(job.salary);
        return (
            (!title || job.title.toLowerCase().includes(title.toLowerCase())) &&
            (!company || job.company.toLowerCase().includes(company.toLowerCase())) &&
            (!location || job.location.toLowerCase().includes(location.toLowerCase())) &&
            (!contract || job.contract === contract) &&
            (!sector || job.title.toLowerCase().includes(sector.toLowerCase())) &&
            (!experience || job.title.toLowerCase().includes(experience.toLowerCase())) &&
            salaryRange[0] >= salaryMin &&
            salaryRange[1] <= salaryMax
        );
    });

    // Sort
    const sortBy = document.getElementById('sort-jobs')?.value || 'relevance';
    if (sortBy === 'salary-high') {
        results.sort((a, b) => extractSalaryRange(b.salary)[0] - extractSalaryRange(a.salary)[0]);
    } else if (sortBy === 'salary-low') {
        results.sort((a, b) => extractSalaryRange(a.salary)[0] - extractSalaryRange(b.salary)[0]);
    }

    document.getElementById('result-count').textContent = results.length;
    renderJobsList(results, 'advanced-jobs-list');
}

function renderJobsList(jobs, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = jobs.length ? jobs.map(job => `
        <li class="job-card" onclick='showJobDetails(${jsString(job._id)})' style="cursor: pointer; transition: all 0.2s ease;">
            <div class="job-info">
                <div class="job-title">${escapeHtml(job.title)}</div>
                <p style="margin: 8px 0;"><strong>${escapeHtml(job.company)}</strong></p>
                <div class="job-meta">
                    <span class="tag">📍 ${escapeHtml(job.location)}</span>
                    <span class="tag">${escapeHtml(job.contract)}</span>
                    <span class="tag salary">💰 ${escapeHtml(job.salary)}</span>
                </div>
                ${job.description ? `<p style="margin-top: 12px; font-size: 14px;">${escapeHtml(job.description)}</p>` : ''}
            </div>
            <div class="job-actions">
                <button class="btn-icon" onclick='event.stopPropagation(); toggleFavorite(${jsString(job._id)}, ${jsString(job.title)})'>
                    ${state.favorites.has(job._id) ? '❤️' : '🤍'}
                </button>
            </div>
        </li>
    `).join('') : '<p style="text-align: center; color: var(--text-secondary); padding: 40px;">Aucune offre ne correspond à vos critères</p>';
}

function toggleFavorite(jobId, jobTitle) {
    if (state.favorites.has(jobId)) {
        state.favorites.delete(jobId);
    } else {
        state.favorites.add(jobId);
        addToHistory(jobId, jobTitle, 'favorite');
    }
    saveState();
    updateDashboard();
    performAdvancedSearch();
    renderFavorites();
    showToast(state.favorites.has(jobId) ? '❤️ Ajouté aux favoris' : '🤍 Retiré des favoris', 'success');
}

// Appointments
async function createAppointment(e) {
    e.preventDefault();
    const name = document.getElementById('appt-name').value;
    const email = document.getElementById('appt-email').value;
    const dateTime = document.getElementById('appt-datetime').value;
    const purpose = document.getElementById('appt-purpose').value;
    const notes = document.getElementById('appt-notes').value;

    try {
        const response = await fetch('/api/appointments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, dateTime, purpose, notes, status: 'prévu' })
        });

        if (response.ok) {
            document.getElementById('advanced-appointment-form').reset();
            await loadAppointments();
            renderAppointments('all');
            showToast('✅ Rendez-vous créé avec succès!', 'success');
        }
    } catch (error) {
        showToast('❌ Erreur lors de la création du RDV', 'error');
    }
}

function renderSlots() {
    const container = document.getElementById('advanced-slots');
    if (!container) return;

    container.innerHTML = state.allSlots.map(slot => `
        <li style="display: flex; justify-content: space-between; align-items: center;">
            <div>
                <p style="font-weight: 600;">📅 ${new Date(slot.dateTime).toLocaleDateString('fr-FR')} à ${new Date(slot.dateTime).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}</p>
                <p style="color: var(--text-secondary);">👤 ${escapeHtml(slot.advisor)}</p>
                <span style="padding: 4px 8px; border-radius: 4px; background: ${slot.booked ? '#fecaca' : '#86efac'}; color: ${slot.booked ? '#991b1b' : '#166534'};font-size: 12px;">
                    ${slot.booked ? '🔒 Réservé' : '✅ Disponible'}
                </span>
            </div>
            ${!slot.booked ? `<button class="btn btn-primary btn-small" onclick='bookSlot(${jsString(slot._id)})'>Réserver</button>` : ''}
        </li>
    `).join('');
}

async function bookSlot(slotId) {
    try {
        const name = state.profile.name || 'Client';
        const response = await fetch(`/api/slots/${slotId}/book`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, purpose: 'Entretien' })
        });

        if (response.ok) {
            await loadSlots();
            await loadAppointments();
            renderSlots();
            renderAppointments('all');
            showToast('✅ Créneau réservé!', 'success');
        }
    } catch (error) {
        showToast('❌ Erreur lors de la réservation', 'error');
    }
}

function renderAppointments(filter = 'all') {
    const container = document.getElementById('advanced-appointments');
    if (!container) return;

    let appointments = state.appointments;
    if (filter !== 'all') {
        appointments = appointments.filter(a => a.status === filter);
    }

    container.innerHTML = appointments.length ? appointments.map(a => `
        <li>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;">
                <div style="flex: 1;">
                    <h4>${escapeHtml(a.purpose)}</h4>
                    <p style="color: var(--text-secondary); font-size: 14px;">👤 ${escapeHtml(a.name)}</p>
                    <p style="color: var(--text-secondary); font-size: 14px;">📅 ${new Date(a.dateTime).toLocaleDateString('fr-FR')} à ${new Date(a.dateTime).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}</p>
                    ${a.advisor ? `<p style="color: var(--text-secondary); font-size: 14px;">👨‍💼 Conseiller: ${escapeHtml(a.advisor)}</p>` : ''}
                    <span style="padding: 4px 8px; border-radius: 4px; background: ${getStatusColor(a.status)}; display: inline-block; margin-top: 8px; font-size: 12px;">
                        ${getStatusEmoji(a.status)} ${escapeHtml(a.status)}
                    </span>
                </div>
                <button class="btn btn-secondary btn-small" onclick='editAppointment(${jsString(a._id)})'>✏️ Éditer</button>
            </div>
            ${a.notes ? `<p style="margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 14px;">📝 ${a.notes}</p>` : ''}
        </li>
    `).join('') : '<p style="text-align: center; color: var(--text-secondary); padding: 40px;">Aucun rendez-vous</p>';
}

function editAppointment(id) {
    const appt = state.appointments.find(a => a._id === id);
    if (!appt) return;

    showModal(`
        <h2>Éditer le rendez-vous</h2>
        <form style="display: flex; flex-direction: column; gap: 12px; margin-top: 16px;">
            <input type="text" value="${escapeHtml(appt.purpose)}" id="edit-purpose" placeholder="Objet" />
            <select id="edit-status">
                <option value="prévu" ${appt.status === 'prévu' ? 'selected' : ''}>⏳ Prévu</option>
                <option value="terminé" ${appt.status === 'terminé' ? 'selected' : ''}>✅ Terminé</option>
                <option value="annulé" ${appt.status === 'annulé' ? 'selected' : ''}>❌ Annulé</option>
            </select>
            <textarea id="edit-notes" placeholder="Notes" rows="4">${escapeHtml(appt.notes || '')}</textarea>
            <button type="button" class="btn btn-primary" onclick='saveEditAppointment(${jsString(id)})'>Enregistrer</button>
        </form>
    `);
}

async function saveEditAppointment(id) {
    const purpose = document.getElementById('edit-purpose').value;
    const status = document.getElementById('edit-status').value;
    const notes = document.getElementById('edit-notes').value;

    try {
        const response = await fetch(`/api/appointments/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ purpose, status, notes })
        });

        if (response.ok) {
            await loadAppointments();
            renderAppointments('all');
            closeModal();
            showToast('✅ Rendez-vous mis à jour!', 'success');
        }
    } catch (error) {
        showToast('❌ Erreur lors de la mise à jour', 'error');
    }
}

// Favorites
function renderFavorites() {
    const container = document.getElementById('favorites-list');
    if (!container) return;

    const favoriteJobs = state.allJobs.filter(j => state.favorites.has(j._id));
    document.getElementById('fav-count').textContent = favoriteJobs.length;

    container.innerHTML = favoriteJobs.length ? favoriteJobs.map(job => `
        <li class="job-card">
            <div class="job-info">
                <div class="job-title">${escapeHtml(job.title)}</div>
                <p><strong>${escapeHtml(job.company)}</strong> - ${escapeHtml(job.location)}</p>
                <div class="job-meta" style="margin-top: 8px;">
                    <span class="tag">${escapeHtml(job.contract)}</span>
                    <span class="tag salary">💰 ${escapeHtml(job.salary)}</span>
                </div>
            </div>
            <button class="btn-icon" onclick='toggleFavorite(${jsString(job._id)}, ${jsString(job.title)})'>❤️</button>
        </li>
    `).join('') : '<p style="text-align: center; color: var(--text-secondary); padding: 40px;">Vous n\'avez pas d\'offres favorites</p>';
}

// Profile
function renderProfile() {
    document.getElementById('profile-name').value = state.profile.name || '';
    document.getElementById('profile-email').value = state.profile.email || '';
    document.getElementById('profile-phone').value = state.profile.phone || '';
    document.getElementById('profile-experience').value = state.profile.experience || '';
    document.getElementById('profile-sector').value = state.profile.sector || '';
    document.getElementById('profile-bio').value = state.profile.bio || '';

    document.getElementById('notifications-enabled').checked = state.settings.notifications;
    document.getElementById('email-reminders').checked = state.settings.emailReminders;
    document.getElementById('recommendations').checked = state.settings.recommendations;
}

async function saveProfile(e) {
    e.preventDefault();
    state.profile = {
        name: document.getElementById('profile-name').value,
        email: document.getElementById('profile-email').value,
        phone: document.getElementById('profile-phone').value,
        experience: document.getElementById('profile-experience').value,
        sector: document.getElementById('profile-sector').value,
        bio: document.getElementById('profile-bio').value
    };
    saveState();
    showToast('✅ Profil enregistré!', 'success');
}

// Analytics
function renderAnalytics() {
    renderHistory();
    // Additional analytics can be added here
}

function renderHistory() {
    const container = document.getElementById('full-history');
    if (!container) return;

    const sorted = [...state.appointments].sort((a, b) => new Date(b.dateTime) - new Date(a.dateTime));
    container.innerHTML = sorted.map(a => `
        <li>
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <h4>${escapeHtml(a.purpose)}</h4>
                    <p style="color: var(--text-secondary); font-size: 14px;">${new Date(a.dateTime).toLocaleDateString('fr-FR')}</p>
                </div>
                <span style="padding: 4px 8px; border-radius: 4px; background: ${getStatusColor(a.status)}; font-size: 12px;">
                    ${getStatusEmoji(a.status)} ${escapeHtml(a.status)}
                </span>
            </div>
        </li>
    `).join('');
}

// Utility Functions
function extractSalaryRange(salaryStr) {
    if (!salaryStr) return [0, 999999];
    const matches = salaryStr.match(/\d+/g);
    if (matches && matches.length >= 2) {
        return [parseInt(matches[0]), parseInt(matches[1])];
    }
    return [0, 999999];
}

function getStatusColor(status) {
    const colors = {
        'prévu': 'rgba(37, 99, 235, 0.1)',
        'terminé': 'rgba(16, 185, 129, 0.1)',
        'annulé': 'rgba(239, 68, 68, 0.1)'
    };
    return colors[status] || 'rgba(107, 114, 128, 0.1)';
}

function getStatusEmoji(status) {
    const emojis = {
        'prévu': '⏳',
        'terminé': '✅',
        'annulé': '❌'
    };
    return emojis[status] || '❓';
}

function addToHistory(jobId, jobTitle, action) {
    state.history.push({
        id: jobId,
        title: jobTitle,
        action,
        date: new Date().toISOString()
    });
    saveState();
}

function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    setTimeout(() => toast.classList.remove('show'), 3000);
}

function showModal(content) {
    const modal = document.getElementById('modal');
    const body = document.getElementById('modal-body');
    body.innerHTML = content;
    modal.classList.add('active');
}

function closeModal() {
    document.getElementById('modal').classList.remove('active');
}

// Theme Toggle
function toggleTheme() {
    document.body.classList.toggle('dark-mode');
    state.settings.darkMode = document.body.classList.contains('dark-mode');
    saveState();
}

function applyTheme() {
    if (state.settings.darkMode) {
        document.body.classList.add('dark-mode');
    }
}

// Export Functions
function exportToCSV() {
    const data = [
        ['Date', 'Objet', 'Nom', 'Statut', 'Notes'],
        ...state.appointments.map(a => [
            new Date(a.dateTime).toLocaleDateString('fr-FR'),
            a.purpose,
            a.name,
            a.status,
            a.notes || ''
        ])
    ];

    let csv = data.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
    downloadFile(csv, 'careerflow-export.csv', 'text/csv');
    showToast('✅ Données exportées en CSV!', 'success');
}

function exportToPDF() {
    let content = 'CareerFlow - Rapport de candidatures\n\n';
    state.appointments.forEach(a => {
        content += `${escapeHtml(a.purpose)}\n`;
        content += `Date: ${new Date(a.dateTime).toLocaleDateString('fr-FR')}\n`;
        content += `Statut: ${escapeHtml(a.status)}\n`;
        content += `Notes: ${a.notes || 'Aucune'}\n\n`;
    });
    
    downloadFile(content, 'careerflow-export.txt', 'text/plain');
    showToast('✅ Rapport généré!', 'success');
}

function clearAllData() {
    if (confirm('⚠️ Êtes-vous sûr? Cette action est irréversible!')) {
        localStorage.clear();
        location.reload();
    }
}


// Job Details
function showJobDetails(jobId) {
    const job = state.allJobs.find(j => j._id === jobId);
    if (!job) return;

    // Remplir les détails
    document.getElementById('detail-title').textContent = job.title;
    document.getElementById('detail-company').textContent = job.company + ' - ' + job.location;
    document.getElementById('detail-job-title').textContent = job.title;
    document.getElementById('detail-company-full').textContent = job.company;
    document.getElementById('detail-location').textContent = job.location;
    document.getElementById('detail-contract').textContent = job.contract;
    document.getElementById('detail-salary').textContent = job.salary;
    document.getElementById('detail-company-info').textContent = job.company;
    document.getElementById('detail-description').textContent = job.description || 'Pas de description disponible';
    
    // Meta tags
    const metaContainer = document.getElementById('detail-meta');
    metaContainer.innerHTML = `
        <span class="tag">📍 ${escapeHtml(job.location)}</span>
        <span class="tag">${escapeHtml(job.contract)}</span>
        <span class="tag salary">💰 ${escapeHtml(job.salary)}</span>
    `;

    // Update favorite button
    const favBtn = document.getElementById('detail-favorite-btn');
    favBtn.textContent = state.favorites.has(jobId) ? '❤️' : '🤍';
    favBtn.onclick = () => toggleFavoriteFromDetail(jobId, job.title);

    // Update apply button
    document.getElementById('detail-apply-btn').onclick = () => {
        addToHistory(jobId, job.title, 'apply');
        showToast('✅ Candidature enregistrée!', 'success');
    };

    // Schedule button
    document.getElementById('detail-schedule-btn').onclick = () => {
        switchSection('appointments');
        document.getElementById('appt-purpose').value = 'Entretien - ' + job.title;
    };

    // Share button
    document.getElementById('detail-share-btn').onclick = () => {
        const text = `Découvrez cette offre: ${job.title} chez ${job.company} (${job.location}) - ${job.salary}`;
        if (navigator.share) {
            navigator.share({ title: 'CareerFlow', text: text });
        } else {
            showToast('📋 Offre copiée!', 'success');
        }
    };

    // Back button
    document.getElementById('back-to-jobs').onclick = () => switchSection('jobs');

    // Switch to detail section
    switchSection('job-details');
}

function toggleFavoriteFromDetail(jobId, jobTitle) {
    toggleFavorite(jobId, jobTitle);
    const favBtn = document.getElementById('detail-favorite-btn');
    favBtn.textContent = state.favorites.has(jobId) ? '❤️' : '🤍';
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}
