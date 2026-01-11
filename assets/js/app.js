let allJobs = [];
let savedJobs = JSON.parse(localStorage.getItem('savedJobs')) || [];

// --- DOM ELEMENTS ---
const jobContainer = document.getElementById('job-container');
const savedQty = document.getElementById('saved-qty');
const toastContainer = document.getElementById('toast-container');

// --- 1. INITIALIZATION ---

async function init() {
    // 1. Show Skeleton Screens (Loading State)
    renderSkeletons();

    try {
        // 2. Simulate API Latency (1.5 seconds) to demonstrate loading state
        await new Promise(resolve => setTimeout(resolve, 1500));

        // 3. Fetch Data
        const response = await fetch('jobs.json');
        if (!response.ok) throw new Error('Failed to load job data');
        
        allJobs = await response.json();
        
        // OPTIONAL: Force the first job to be "Today" for demo purposes
        if(allJobs.length > 0) {
            allJobs[0].postedDate = new Date().toISOString().split('T')[0];
        }

        // 4. Initial Render
        renderJobs(allJobs);
        updateSavedCount();

    } catch (error) {
        console.error("Error:", error);
        jobContainer.innerHTML = `
            <div style="text-align: center; padding: 40px; color: var(--text-muted);">
                <h3>⚠️ Failed to load jobs</h3>
                <p>Please check if <b>jobs.json</b> exists and is valid.</p>
            </div>
        `;
    }
}

// --- 2. RENDERING LOGIC ---

// Render Skeleton Loaders (Shimmer Effect)
function renderSkeletons() {
    jobContainer.innerHTML = Array(4).fill(0).map(() => `
        <div class="skeleton">
            <div class="sk-line sk-w-30"></div>
            <div class="sk-line sk-w-70"></div>
            <div class="sk-line sk-w-50" style="margin-top: 20px;"></div>
            <div class="sk-line sk-w-50"></div>
        </div>
    `).join('');
}

// Render Actual Job Cards
function renderJobs(jobs) {
    jobContainer.innerHTML = '';
    
    // Empty State
    if (jobs.length === 0) {
        jobContainer.innerHTML = `
            <div style="text-align: center; padding: 40px; border: 1px dashed var(--border); border-radius: 12px; color: var(--text-muted);">
                <h3>No jobs found</h3>
                <p>Try adjusting your search or filters.</p>
            </div>
        `;
        return;
    }

    // Map through jobs and create HTML
    jobs.forEach((job, index) => {
        const isSaved = savedJobs.includes(job.id);
        const timeAgo = getTimeAgo(job.postedDate);
        
        const card = document.createElement('div');
        card.className = 'job-card';
        // Add staggered animation delay for a polished feel
        card.style.animationDelay = `${index * 100}ms`;
        
        card.innerHTML = `
            <div class="card-header">
                <div>
                    <span class="company">${job.company}</span>
                    <h3 class="job-title">${job.title}</h3>
                </div>
                <button class="btn-save ${isSaved ? 'active' : ''}" data-id="${job.id}" aria-label="Save Job">
                    ${isSaved ? '❤️' : '🤍'}
                </button>
            </div>
            <div class="meta">
                <span>📍 ${job.location}</span>
                <span>💼 ${job.type}</span>
                <span>💰 ${job.salary}</span>
            </div>
            <div class="tags">
                ${job.tags.map(tag => `<span class="tag">${tag}</span>`).join('')}
            </div>
            <span class="time-posted">🕒 Posted ${timeAgo}</span>
            <button class="btn-details" onclick="openModal(${job.id})">View Details</button>
        `;
        jobContainer.appendChild(card);
    });
}

// --- 3. FILTER LOGIC ---

function filterJobs() {
    const searchTerm = document.getElementById('search-input').value.toLowerCase();
    const typeFilter = document.getElementById('type-filter').value;
    const levelFilter = document.getElementById('level-filter').value;
    const showSavedOnly = document.getElementById('saved-filter').checked;

    const filtered = allJobs.filter(job => {
        // Search Logic (Title, Company, or Tags)
        const matchesSearch = job.title.toLowerCase().includes(searchTerm) || 
                              job.company.toLowerCase().includes(searchTerm) ||
                              job.tags.some(t => t.toLowerCase().includes(searchTerm));
        
        // Dropdown Logic
        const matchesType = typeFilter === 'all' || job.type === typeFilter;
        const matchesLevel = levelFilter === 'all' || job.level === levelFilter;
        
        // Saved Toggle Logic
        const matchesSaved = !showSavedOnly || savedJobs.includes(job.id);

        return matchesSearch && matchesType && matchesLevel && matchesSaved;
    });

    renderJobs(filtered);
}

// --- 4. INTERACTIONS (Save & Modal) ---

// Event Delegation for Save Button
jobContainer.addEventListener('click', (e) => {
    if (e.target.classList.contains('btn-save')) {
        e.stopPropagation(); // Stop card click event
        const jobId = parseInt(e.target.dataset.id);
        
        if (savedJobs.includes(jobId)) {
            // Unsave
            savedJobs = savedJobs.filter(id => id !== jobId);
            e.target.classList.remove('active');
            e.target.innerText = '🤍';
            showToast('Removed from Saved Jobs');
        } else {
            // Save
            savedJobs.push(jobId);
            e.target.classList.add('active');
            e.target.innerText = '❤️';
            showToast('Job Saved Successfully!');
        }
        
        // Persist to LocalStorage
        localStorage.setItem('savedJobs', JSON.stringify(savedJobs));
        updateSavedCount();

        // If currently viewing "Saved Only", refresh list to remove unsaved item
        if(document.getElementById('saved-filter').checked) {
            filterJobs();
        }
    }
});

function updateSavedCount() {
    savedQty.innerText = savedJobs.length;
}

// --- 5. MODAL LOGIC ---

const modal = document.getElementById('job-modal');
const modalBody = document.getElementById('modal-body');

function openModal(id) {
    const job = allJobs.find(j => j.id === id);
    if(!job) return;

    modalBody.innerHTML = `
        <h2 style="color: var(--accent)">${job.title}</h2>
        <p style="font-size: 0.95rem; color: var(--text-muted);">${job.company} • ${job.location}</p>
        
        <hr style="border: 0; border-top: 1px solid var(--border); margin: 20px 0;">
        
        <h3 style="margin-bottom: 10px;">Job Description</h3>
        <p class="text-muted" style="margin-bottom: 20px; line-height: 1.8;">${job.description}</p>
        
        <div class="meta" style="flex-wrap: wrap; background: rgba(255,255,255,0.05); padding: 15px; border-radius: 8px;">
            <span style="margin-right: 15px;"><strong>Level:</strong> ${job.level}</span>
            <span style="margin-right: 15px;"><strong>Type:</strong> ${job.type}</span>
            <span><strong>Salary:</strong> ${job.salary}</span>
        </div>
        
        <a href="${job.link}" target="_blank" style="display: block; text-align: center; background: var(--accent); color: white; padding: 14px; border-radius: 8px; text-decoration: none; margin-top: 25px; font-weight: 700; transition: opacity 0.2s;">
            Apply Now 🚀
        </a>
    `;
    modal.style.display = "block";
}

// Close Modal Events
document.querySelector('.close-modal').onclick = () => modal.style.display = "none";
window.onclick = (e) => { if (e.target == modal) modal.style.display = "none"; };

// --- 6. UTILITY FUNCTIONS ---

// Calculate "Time Ago"
function getTimeAgo(dateString) {
    if (!dateString) return 'recently';
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays <= 1) return 'Today';
    return `${diffDays} days ago`;
}

// Show Toast Notification
function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>✅</span> ${message}`;
    toastContainer.appendChild(toast);

    // Animate In
    setTimeout(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateX(0)';
    }, 10);

    // Remove after 3 seconds
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// --- 7. EVENT LISTENERS ---
document.getElementById('search-input').addEventListener('input', filterJobs);
document.getElementById('type-filter').addEventListener('change', filterJobs);
document.getElementById('level-filter').addEventListener('change', filterJobs);
document.getElementById('saved-filter').addEventListener('change', filterJobs);
document.getElementById('theme-toggle').onclick = () => document.body.classList.toggle('light-theme');

// --- START APP ---
init();