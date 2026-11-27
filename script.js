import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
    createUserWithEmailAndPassword,
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
    collection,
    deleteDoc,
    doc,
    getFirestore,
    getDocs,
    setDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const firebaseConfigured = Object.values(firebaseConfig).every(value =>
    typeof value === "string" && value.trim() && !value.startsWith("YOUR_")
);
const firebaseApp = firebaseConfigured ? initializeApp(firebaseConfig) : null;
const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;
const firestore = firebaseApp ? getFirestore(firebaseApp) : null;
const remoteCollectionCache = new Map();
const remoteWriteQueue = new Map();
const firestoreCollections = ["transactions", "sbSavingsPlans", "sbCalendarEntries"];

// =====================================
// 1. ELEMENTS
// =====================================

const $ = id => document.getElementById(id);

const authSection = $("authSection");
const appSection = $("appSection");
const authForm = $("authForm");
const authMessage = $("authMessage");
const appMessage = $("appMessage");

const loginTab = $("loginTab");
const signupTab = $("signupTab");
const authSubmit = $("authSubmit");
const confirmPasswordBox = $("confirmPasswordBox");

const emailInput = $("email");
const passwordInput = $("password");
const confirmPasswordInput = $("confirmPassword");

const transactionForm = $("transactionForm");
const transactionList = $("transactionList");
const expenseAnalysis = $("expenseAnalysis");

const amountInput = $("amount");
const categorySelect = $("category");
const descriptionInput = $("description");
const dateInput = $("date");
const typeInput = $("type");
const receiptImageInput = $("receiptImage");
const receiptScanStatus = $("receiptScanStatus");
let receiptOcrWorker = null;

const incomeBtn = $("incomeBtn");
const expenseBtn = $("expenseBtn");
const monthPicker = $("monthPicker");

const sectionMenuToggle = $("sectionMenuToggle");
const sectionMenuItems = $("sectionMenuItems");
let selectedSavingsPlanId = null;
let selectedAchievementId = null;
let activeSectionId = null;

$("savingsPlanForm").addEventListener("submit", event => {
    event.preventDefault();
    if (!currentUser) return;
    const name = $("savingsPlanName").value.trim();
    const startDate = $("savingsStartDate").value;
    const endDate = $("savingsEndDate").value;
    const targetAmount = Number($("savingsTargetAmount").value);
    if (!name || endDate < startDate || !Number.isSafeInteger(targetAmount) || targetAmount <= 0) {
        alert(t("invalidFields"));
        return;
    }
    addLocalRecord(currentUser.uid, "sbSavingsPlans", {
        name, startDate, endDate, targetAmount, currentAmount: 0, deposits: [], createdAt: Date.now()
    });
    $("savingsPlanForm").reset();
    $("savingsStartDate").value = today;
    renderSavingsPlans();
});

$("savingsPlanList").addEventListener("click", event => {
    const button = event.target.closest("[data-savings-plan]");
    if (!button) return;
    selectedSavingsPlanId = button.dataset.savingsPlan;
    renderSavingsPlans();
    $("selectedSavingsPlan").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

$("selectedSavingsPlan").addEventListener("submit", event => {
    if (!event.target.matches("#savingsDepositForm")) return;
    event.preventDefault();
    if (!currentUser) return;
    const plans = readLocalCollection(currentUser.uid, "sbSavingsPlans");
    const plan = plans.find(item => item.id === selectedSavingsPlanId);
    const amount = Number($("savingsDepositAmount").value);
    if (!plan || !Number.isSafeInteger(amount) || amount <= 0) return;
    const previousAmount = Number(plan.currentAmount) || 0;
    const nextAmount = previousAmount + amount;
    const targetAmount = Number(plan.targetAmount) || 0;
    const reachedTarget = targetAmount > 0 && nextAmount >= targetAmount;
    const completedNow = reachedTarget && !plan.completedAt;
    updateLocalRecord(currentUser.uid, "sbSavingsPlans", plan.id, {
        currentAmount: nextAmount,
        deposits: [...(plan.deposits || []), { amount, date: today }],
        ...(completedNow ? { completedAt: today } : {})
    });
    if (completedNow) selectedSavingsPlanId = null;
    renderSavingsPlans();
    renderAchievements();
    if (completedNow) activateSection("achievementsSection");
});

$("selectedSavingsPlan").addEventListener("click", event => {
    if (!event.target.closest("[data-delete-savings-plan]" ) || !currentUser) return;
    if (!confirm(t("svDeleteConfirm"))) return;
    deleteLocalRecord(currentUser.uid, "sbSavingsPlans", selectedSavingsPlanId);
    selectedSavingsPlanId = null;
    renderSavingsPlans();
});

function renderSavingsPlans() {
    const plans = currentUser ? readLocalCollection(currentUser.uid, "sbSavingsPlans").filter(plan =>
        (Number(plan.currentAmount) || 0) < (Number(plan.targetAmount) || 0)
    ) : [];
    if (!plans.some(plan => plan.id === selectedSavingsPlanId)) selectedSavingsPlanId = null;
    $("savingsPlanList").innerHTML = plans.length ? plans.map(plan => {
        const saved = Number(plan.currentAmount) || 0;
        const target = Number(plan.targetAmount) || 0;
        const percent = target ? Math.min(saved / target * 100, 100) : 0;
        return `<article class="savings-plan-card ${plan.id === selectedSavingsPlanId ? "selected" : ""}">
            <button type="button" class="savings-plan-select" data-savings-plan="${escapeHTML(plan.id)}">
                <strong>${escapeHTML(plan.name)}</strong>
                <span>${escapeHTML(plan.startDate)} → ${escapeHTML(plan.endDate)}</span>
                <span>${formatMoney(saved)} / ${formatMoney(target)}</span>
                <span class="savings-progress-track"><span style="width:${percent}%"></span></span>
            </button>
        </article>`;
    }).join("") : `<p class="empty-message">${t("svEmpty")}</p>`;

    const selected = plans.find(plan => plan.id === selectedSavingsPlanId);
    const detail = $("selectedSavingsPlan");
    if (!selected) {
        detail.classList.add("hidden");
        detail.innerHTML = "";
        return;
    }
    const saved = Number(selected.currentAmount) || 0;
    const target = Number(selected.targetAmount) || 0;
    const percent = target ? Math.min(saved / target * 100, 100) : 0;
    detail.classList.remove("hidden");
    detail.innerHTML = `<div class="savings-detail-heading"><div><h3>${escapeHTML(selected.name)}</h3><p>${escapeHTML(selected.startDate)} → ${escapeHTML(selected.endDate)}</p></div>
        <button type="button" class="delete-savings-btn" data-delete-savings-plan>${t("svDelete")}</button></div>
        <div class="savings-progress-track"><span style="width:${percent}%"></span></div>
        <p class="savings-total">${formatMoney(saved)} <span>/ ${formatMoney(target)} (${percent.toFixed(0)}%)</span></p>
        <form id="savingsDepositForm" class="savings-deposit-form"><label>${t("svAddAmount")}<input id="savingsDepositAmount" type="number" min="1" step="1" required></label><button type="submit" class="primary-btn">${t("svAddBtn")}</button></form>
        ${(selected.deposits || []).length ? `<ul class="savings-deposit-history">${[...selected.deposits].reverse().map(item => `<li><span>${escapeHTML(item.date)}</span><strong>+${formatMoney(item.amount)}</strong></li>`).join("")}</ul>` : ""}`;
}

function renderAchievements() {
    const completed = currentUser ? readLocalCollection(currentUser.uid, "sbSavingsPlans")
        .filter(plan => (Number(plan.currentAmount) || 0) >= (Number(plan.targetAmount) || 0))
        .sort((a, b) => (Number(b.currentAmount) || 0) - (Number(a.currentAmount) || 0)) : [];
    if (!completed.some(plan => plan.id === selectedAchievementId)) selectedAchievementId = null;
    const selected = completed.find(plan => plan.id === selectedAchievementId);
    const achievementCards = completed.length ? completed.map(plan => `
        <button type="button" class="achievement-card" data-achievement="${escapeHTML(plan.id)}">
            <div class="achievement-badge" aria-hidden="true">&#x2605;</div>
            <div><h3>${escapeHTML(plan.name)}</h3>
                <p>${escapeHTML(plan.startDate)} &rarr; ${escapeHTML(plan.endDate)}</p>
                <strong>${formatMoney(plan.currentAmount)} / ${formatMoney(plan.targetAmount)}</strong>
                <small>${t("acCompletedOn")} ${escapeHTML(plan.completedAt || plan.endDate)}</small>
            </div>
        </button>`).join("") : `<p class="empty-message">${t("acEmpty")}</p>`;
    if (!selected) {
        $("achievementsList").innerHTML = achievementCards;
        return;
    }
    $("achievementsList").innerHTML = `<section class="achievement-memory">
        <button type="button" class="achievement-back-btn" data-achievement-back>&larr; ${t("acBack")}</button>
        <h3>${escapeHTML(selected.name)} - ${t("acMemory")}</h3>
        ${selected.memoryImage ? `<img class="achievement-photo" src="${escapeHTML(selected.memoryImage)}" alt="${escapeHTML(selected.name)} ${t("acImageAlt")}">` : ""}
        <form id="achievementMemoryForm">
            <label>${t("acNote")}<textarea name="memoryNote" maxlength="1000" rows="4">${escapeHTML(selected.memoryNote || "")}</textarea></label>
            <label>${t("acPhoto")}<input name="memoryImage" type="file" accept="image/*"></label>
            <div class="achievement-memory-actions"><button type="submit" class="primary-btn">${t("acSave")}</button>
                ${selected.memoryImage ? `<button type="button" data-remove-achievement-photo>${t("acRemovePhoto")}</button>` : ""}</div>
        </form>
    </section>`;
}

$("achievementsList").addEventListener("click", event => {
    if (event.target.closest("[data-achievement-back]")) {
        selectedAchievementId = null;
        renderAchievements();
        return;
    }
    const openButton = event.target.closest("[data-achievement]");
    if (openButton) {
        selectedAchievementId = openButton.dataset.achievement;
        renderAchievements();
        $("achievementMemoryForm")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
    }
    if (event.target.closest("[data-remove-achievement-photo]") && currentUser && selectedAchievementId) {
        const plan = readLocalCollection(currentUser.uid, "sbSavingsPlans").find(item => item.id === selectedAchievementId);
        if (plan) updateLocalRecord(currentUser.uid, "sbSavingsPlans", plan.id, { memoryImage: "" });
        renderAchievements();
    }
});

$("achievementsList").addEventListener("submit", async event => {
    if (!event.target.matches("#achievementMemoryForm") || !currentUser || !selectedAchievementId) return;
    event.preventDefault();
    const plan = readLocalCollection(currentUser.uid, "sbSavingsPlans").find(item => item.id === selectedAchievementId);
    if (!plan) return;
    const form = event.target;
    let memoryImage = plan.memoryImage || "";
    const file = form.elements.memoryImage.files[0];
    try {
        if (file) memoryImage = await resizeAchievementImage(file);
    } catch (error) {
        alert("Could not save that image. Please choose another image.");
        return;
    }
    updateLocalRecord(currentUser.uid, "sbSavingsPlans", plan.id, {
        memoryNote: form.elements.memoryNote.value.trim(), memoryImage
    });
    renderAchievements();
});

async function resizeAchievementImage(file) {
    if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 1000;
    const cropSize = Math.min(bitmap.width, bitmap.height);
    const cropX = (bitmap.width - cropSize) / 2;
    const cropY = (bitmap.height - cropSize) / 2;
    canvas.getContext("2d").drawImage(bitmap, cropX, cropY, cropSize, cropSize, 0, 0, 1000, 1000);
    bitmap.close();
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not process image.")), "image/jpeg", 0.68));
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function updateSectionMenuLabel() {
    const label = activeSectionId
        ? sectionMenuItems.querySelector(`[data-section="${activeSectionId}"]`)?.textContent.trim()
        : t("navMenu");
    if (label) sectionMenuToggle.querySelector("span")?.replaceChildren(document.createTextNode(label));
}

function activateSection(sectionId) {
    const financeSections = new Set(["entrySection", "analysisSection", "comparisonSection"]);
    document.querySelectorAll(".app-view").forEach(section => {
        const visible = sectionId === "entrySection"
            ? financeSections.has(section.id)
            : section.id === sectionId;
        section.classList.toggle("hidden", !visible);
    });
    document.querySelector(".summary").classList.toggle("hidden", sectionId !== "entrySection");
    sectionMenuItems.classList.add("hidden");
    sectionMenuToggle.setAttribute("aria-expanded", "false");
    activeSectionId = sectionId;
    updateSectionMenuLabel();
    if (currentUser) {
        try {
            localStorage.setItem(`sb_last_section_${currentUser.uid}`, sectionId);
        } catch (error) {
            console.error("Could not remember the active section:", error);
        }
    }
    if (sectionId === "achievementsSection") renderAchievements();
    if (sectionId === "savingsSection") renderSavingsPlans();
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

sectionMenuToggle.addEventListener("click", () => {
    const opening = sectionMenuItems.classList.contains("hidden");
    sectionMenuItems.classList.toggle("hidden", !opening);
    sectionMenuToggle.setAttribute("aria-expanded", String(opening));
});

sectionMenuItems.addEventListener("click", event => {
    const button = event.target.closest("[data-section]");
    if (!button) return;
    activateSection(button.dataset.section);
});



// =====================================
// 2. STATE
// =====================================

let currentUser = null;

let transactions = [];
let currentFilter = "all";



let isSignup = false;

let language = localStorage.getItem("sb_language") || "ko";

function localDateString() {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

const today = localDateString();
let selectedMonth = today.slice(0, 7);
let calendarVisibleMonth = selectedMonth;
let selectedCalendarDate = today;
let editingCalendarEntryId = null;

// =====================================
// 3. TRANSLATIONS
// =====================================

const translations = {
    ko: {
        skip: "본문 바로가기",
        language: "언어",
        subtitle: "나의 수입과 지출을 한눈에 관리하세요.",
        login: "로그인",
        signup: "회원가입",
        email: "이메일",
        password: "비밀번호",
        confirmPassword: "비밀번호 확인",
        logout: "로그아웃",
        refresh: "새로고침",
        balance: "총 잔액",
        income: "수입",
        expense: "지출",
        balanceDesc: "선택한 달의 수입 - 지출",
        incomeDesc: "선택한 달의 수입",
        expenseDesc: "선택한 달의 지출",
        addTitle: "✏️ 새로운 내역 추가",
        addDesc: "수입과 지출을 기록하세요.",
        amount: "금액",
        category: "카테고리",
        description: "내용",
        date: "날짜",
        addButton: "+ 내역 추가",
        historyTitle: "📋 거래 내역",
        historyDesc: "선택한 달의 수입과 지출 기록",
        all: "전체",
        loading: "불러오는 중입니다.",
        empty: "아직 거래 내역이 없습니다.",
        noExpense: "아직 지출 내역이 없습니다.",
        analysisTitle: "📊 지출 분석",
        analysisDesc: "카테고리별 지출 현황",
        comparisonTitle: "📅 전월 비교",
        comparisonDesc: "이번 달과 지난달의 지출을 비교합니다.",
        currentExpense: "선택한 달의 지출",
        previousExpense: "지난달 지출",
        difference: "전월 대비 변화",
        increased: "증가",
        decreased: "감소",
        same: "변화 없음",
        noPrevious: "지난달 데이터 없음",
        largest: "가장 많이 지출한 항목",
        reportTitle: "📈 월별 통계 및 보고서",
        trendTitle: "최근 6개월 수입·지출",
        categoryReportTitle: "선택한 달의 지출 카테고리",
        excel: "📊 Excel 다운로드",
        pdf: "📄 PDF 다운로드",
        footer: "🌸 S&B – Smart Budget | 소중한 돈을 스마트하게 관리하세요.",
        delete: "삭제",
        edit: "수정",
        confirmDelete: "이 내역을 삭제하시겠습니까?",
        confirmLogout: "로그아웃하시겠습니까?",
        saved: "저장되었습니다.",
        added: "내역이 추가되었습니다!",
        deleted: "삭제되었습니다.",
        invalidAmount: "올바른 금액을 입력하세요.",
        invalidFields: "모든 항목을 올바르게 입력하세요.",
        passwordMismatch: "비밀번호가 일치하지 않습니다.",
        loginSuccess: "로그인되었습니다.",
        signupSuccess: "회원가입이 완료되었습니다!",
        logoutFailed: "로그아웃에 실패했습니다.",
        saveFailed: "저장하지 못했습니다. 다시 시도하세요.",
        loadFailed: "거래 내역을 불러오지 못했습니다.",
        deleteFailed: "삭제하지 못했습니다.",
        noMonthRecords: "선택한 달의 거래 내역이 없습니다.",
        popupBlocked: "팝업을 허용한 후 다시 시도하세요.",
        emailUsed: "이미 사용 중인 이메일입니다.",
        invalidEmail: "올바른 이메일 주소를 입력하세요.",
        weakPassword: "비밀번호는 6자 이상 입력하세요.",
        invalidCredential: "이메일 또는 비밀번호가 올바르지 않습니다.",
        userNotFound: "등록되지 않은 계정입니다.",
        wrongPassword: "비밀번호가 올바르지 않습니다.",
        tooMany: "요청이 너무 많습니다. 잠시 후 다시 시도하세요.",
        network: "네트워크 연결을 확인하세요.",
        firebaseSetupNeeded: "Firebase 설정을 완료한 뒤 이메일 로그인을 사용할 수 있습니다.",
        firebaseLoadFailed: "계정은 로그인됐지만 데이터를 불러오지 못했습니다. Firestore 규칙과 Firebase 설정을 확인하세요.",
        firebaseAuthDisabled: "Firebase Console에서 이메일/비밀번호 로그인을 켜 주세요.",
        unknownError: "오류가 발생했습니다. 다시 시도하세요.",

        savingsTitle: "💰 나의 저축",
        savingsDesc: "저축 목표를 패키지별로 관리하세요.",
        packageTitle: "저축 패키지",
        packagePlaceholder: "새 패키지 이름",
        packageAdd: "+ 패키지 추가",
        packageSelect: "패키지를 선택하세요.",
        packageSelectDesc: "왼쪽에서 패키지를 선택하세요.",
        packageEmpty: "아직 패키지가 없습니다.",
        packageDeleteConfirm: "이 패키지와 안에 있는 모든 저축 목표를 삭제할까요?",
        goalTitle: "저축 목표 목록",
        goalAdd: "+ 저축 추가",
        goalNew: "새 저축 목표",
        goalEdit: "저축 목표 수정",
        goalName: "저축 이름",
        goalNamePlaceholder: "예: 일본 여행",
        goalTarget: "목표 금액 (₩)",
        goalCurrent: "현재 모은 금액 (₩)",
        goalStart: "시작 날짜",
        goalEnd: "목표 날짜",
        goalSave: "저축 저장",
        goalCancel: "취소",
        goalEmpty: "이 패키지에 등록된 저축 목표가 없습니다.",
        goalDeleteConfirm: "이 저축 목표를 삭제할까요?",
        goalInvalid: "저축 이름, 금액, 날짜를 올바르게 입력하세요.",
        goalSaved: "저축 목표가 저장되었습니다.",
        goalDeleted: "저축 목표가 삭제되었습니다.",
        packageSaved: "패키지가 추가되었습니다.",
        packageDeleted: "패키지가 삭제되었습니다.",
        progress: "달성률",
        remaining: "남은 금액",
        complete: "목표 달성!",
        start: "시작",
        end: "목표 날짜",
        menu: "저축 메뉴",
        incomeCategory: ["월급", "용돈", "아르바이트", "장학금", "기타 수입"],
        expenseCategory: ["식비", "교통비", "쇼핑", "카페", "생활비", "통신비", "문화생활", "교육비", "기타 지출"],
        categoryNames: {
            "월급": "월급",
            "용돈": "용돈",
            "아르바이트": "아르바이트",
            "장학금": "장학금",
            "기타 수입": "기타 수입",
            "식비": "식비",
            "교통비": "교통비",
            "쇼핑": "쇼핑",
            "카페": "카페",
            "생활비": "생활비",
            "통신비": "통신비",
            "문화생활": "문화생활",
            "교육비": "교육비",
            "기타 지출": "기타 지출"
        }
    },

    en: {
        skip: "Skip to content",
        language: "Language",
        subtitle: "Manage your income and expenses at a glance.",
        login: "Login",
        signup: "Sign up",
        email: "Email",
        password: "Password",
        confirmPassword: "Confirm password",
        logout: "Log out",
        refresh: "Refresh",
        balance: "Total balance",
        income: "Income",
        expense: "Expense",
        balanceDesc: "Income - expenses for selected month",
        incomeDesc: "Income for selected month",
        expenseDesc: "Expenses for selected month",
        addTitle: "✏️ Add a transaction",
        addDesc: "Record your income and expenses.",
        amount: "Amount",
        category: "Category",
        description: "Description",
        date: "Date",
        addButton: "+ Add transaction",
        historyTitle: "📋 Transactions",
        historyDesc: "Income and expenses for selected month",
        all: "All",
        loading: "Loading...",
        empty: "No transactions yet.",
        noExpense: "No expenses yet.",
        analysisTitle: "📊 Expense analysis",
        analysisDesc: "Expenses by category",
        comparisonTitle: "📅 Monthly comparison",
        comparisonDesc: "Compare this month with the previous month.",
        currentExpense: "Selected month's expenses",
        previousExpense: "Previous month's expenses",
        difference: "Change from previous month",
        increased: "Increased",
        decreased: "Decreased",
        same: "No change",
        noPrevious: "No previous month data",
        largest: "Largest expense category",
        reportTitle: "📈 Monthly statistics and reports",
        trendTitle: "Income and expenses - last 6 months",
        categoryReportTitle: "Expense categories for selected month",
        excel: "📊 Download Excel",
        pdf: "📄 Download PDF",
        footer: "🌸 S&B – Smart Budget | Manage your money smartly.",
        delete: "Delete",
        edit: "Edit",
        confirmDelete: "Delete this transaction?",
        confirmLogout: "Are you sure you want to log out?",
        saved: "Saved successfully.",
        added: "Transaction added!",
        deleted: "Deleted successfully.",
        invalidAmount: "Please enter a valid amount.",
        invalidFields: "Please complete all fields correctly.",
        passwordMismatch: "Passwords do not match.",
        loginSuccess: "Logged in successfully.",
        signupSuccess: "Registration completed!",
        logoutFailed: "Could not log out.",
        saveFailed: "Could not save. Please try again.",
        loadFailed: "Could not load transactions.",
        deleteFailed: "Could not delete.",
        noMonthRecords: "No transactions for this month.",
        popupBlocked: "Please allow pop-ups and try again.",
        emailUsed: "This email is already in use.",
        invalidEmail: "Please enter a valid email address.",
        weakPassword: "Password must be at least 6 characters.",
        invalidCredential: "Email or password is incorrect.",
        userNotFound: "Account not found.",
        wrongPassword: "Incorrect password.",
        tooMany: "Too many requests. Try again later.",
        network: "Please check your internet connection.",
        firebaseSetupNeeded: "Finish Firebase setup to use email sign-in.",
        firebaseLoadFailed: "Signed in, but data could not be loaded. Check Firebase settings and Firestore rules.",
        firebaseAuthDisabled: "Enable Email/Password sign-in in Firebase Console.",
        unknownError: "An error occurred. Please try again.",

        savingsTitle: "💰 My Savings",
        savingsDesc: "Manage your savings goals by package.",
        packageTitle: "Savings packages",
        packagePlaceholder: "New package name",
        packageAdd: "+ Add package",
        packageSelect: "Select a package.",
        packageSelectDesc: "Choose a package on the left.",
        packageEmpty: "No packages yet.",
        packageDeleteConfirm: "Delete this package and all its savings goals?",
        goalTitle: "Savings goals",
        goalAdd: "+ Add savings",
        goalNew: "New savings goal",
        goalEdit: "Edit savings goal",
        goalName: "Savings name",
        goalNamePlaceholder: "Example: Japan trip",
        goalTarget: "Target amount (₩)",
        goalCurrent: "Current savings (₩)",
        goalStart: "Start date",
        goalEnd: "Target date",
        goalSave: "Save goal",
        goalCancel: "Cancel",
        goalEmpty: "No savings goals in this package yet.",
        goalDeleteConfirm: "Delete this savings goal?",
        goalInvalid: "Enter a valid name, amount and dates.",
        goalSaved: "Savings goal saved.",
        goalDeleted: "Savings goal deleted.",
        packageSaved: "Package added.",
        packageDeleted: "Package deleted.",
        progress: "Progress",
        remaining: "Remaining",
        complete: "Goal achieved!",
        start: "Start",
        end: "Target date",
        menu: "Savings menu",
        incomeCategory: ["Salary", "Allowance", "Part-time job", "Scholarship", "Other income"],
        expenseCategory: ["Food", "Transportation", "Shopping", "Cafe", "Living expenses", "Phone", "Entertainment", "Education", "Other expenses"],
        categoryNames: {
            "월급": "Salary",
            "용돈": "Allowance",
            "아르바이트": "Part-time job",
            "장학금": "Scholarship",
            "기타 수입": "Other income",
            "식비": "Food",
            "교통비": "Transportation",
            "쇼핑": "Shopping",
            "카페": "Cafe",
            "생활비": "Living expenses",
            "통신비": "Phone",
            "문화생활": "Entertainment",
            "교육비": "Education",
            "기타 지출": "Other expenses"
        }
    },

    mn: {
        skip: "Үндсэн хэсэг рүү очих",
        language: "Хэл",
        subtitle: "Орлого, зарлагаа нэг дороос удирдаарай.",
        login: "Нэвтрэх",
        signup: "Бүртгүүлэх",
        email: "Имэйл",
        password: "Нууц үг",
        confirmPassword: "Нууц үг баталгаажуулах",
        logout: "Гарах",
        refresh: "Шинэчлэх",
        balance: "Нийт үлдэгдэл",
        income: "Орлого",
        expense: "Зарлага",
        balanceDesc: "Сонгосон сарын орлого - зарлага",
        incomeDesc: "Сонгосон сарын орлого",
        expenseDesc: "Сонгосон сарын зарлага",
        addTitle: "✏️ Шинэ гүйлгээ нэмэх",
        addDesc: "Орлого болон зарлагаа бүртгээрэй.",
        amount: "Мөнгөн дүн",
        category: "Ангилал",
        description: "Тайлбар",
        date: "Огноо",
        addButton: "+ Гүйлгээ нэмэх",
        historyTitle: "📋 Гүйлгээний түүх",
        historyDesc: "Сонгосон сарын орлого, зарлагын бүртгэл",
        all: "Бүгд",
        loading: "Уншиж байна...",
        empty: "Одоогоор гүйлгээ байхгүй байна.",
        noExpense: "Одоогоор зарлага байхгүй байна.",
        analysisTitle: "📊 Зарлагын шинжилгээ",
        analysisDesc: "Ангилал тус бүрийн зарлага",
        comparisonTitle: "📅 Сарын харьцуулалт",
        comparisonDesc: "Энэ сарын зарлагыг өмнөх сарынхтай харьцуулна.",
        currentExpense: "Сонгосон сарын зарлага",
        previousExpense: "Өмнөх сарын зарлага",
        difference: "Өмнөх сараас өөрчлөгдсөн нь",
        increased: "Өссөн",
        decreased: "Буурсан",
        same: "Өөрчлөлтгүй",
        noPrevious: "Өмнөх сарын мэдээлэл байхгүй",
        largest: "Хамгийн их зарцуулсан ангилал",
        reportTitle: "📈 Сарын тайлан, статистик",
        trendTitle: "Сүүлийн 6 сарын орлого, зарлага",
        categoryReportTitle: "Сонгосон сарын зарлагын ангилал",
        excel: "📊 Excel татах",
        pdf: "📄 PDF татах",
        footer: "🌸 S&B – Smart Budget | Мөнгөө ухаалгаар удирдъя.",
        delete: "Устгах",
        edit: "Засах",
        confirmDelete: "Энэ гүйлгээг устгах уу?",
        confirmLogout: "Системээс гарах уу?",
        saved: "Амжилттай хадгаллаа.",
        added: "Гүйлгээ нэмэгдлээ!",
        deleted: "Амжилттай устгалаа.",
        invalidAmount: "Зөв мөнгөн дүн оруулна уу.",
        invalidFields: "Бүх талбарыг зөв бөглөнө үү.",
        passwordMismatch: "Нууц үг таарахгүй байна.",
        loginSuccess: "Амжилттай нэвтэрлээ.",
        signupSuccess: "Бүртгэл амжилттай үүслээ!",
        logoutFailed: "Системээс гарч чадсангүй.",
        saveFailed: "Хадгалж чадсангүй. Дахин оролдоно уу.",
        loadFailed: "Гүйлгээг уншиж чадсангүй.",
        deleteFailed: "Устгаж чадсангүй.",
        noMonthRecords: "Энэ сард гүйлгээ байхгүй байна.",
        popupBlocked: "Popup цонхыг зөвшөөрөөд дахин оролдоно уу.",
        emailUsed: "Энэ имэйл аль хэдийн бүртгэлтэй байна.",
        invalidEmail: "Зөв имэйл хаяг оруулна уу.",
        weakPassword: "Нууц үг хамгийн багадаа 6 тэмдэгт байна.",
        invalidCredential: "Имэйл эсвэл нууц үг буруу байна.",
        userNotFound: "Бүртгэл олдсонгүй.",
        wrongPassword: "Нууц үг буруу байна.",
        tooMany: "Хэт олон хүсэлт байна. Дараа дахин оролдоно уу.",
        network: "Интернет холболтоо шалгана уу.",
        firebaseSetupNeeded: "Имэйлээр нэвтрэхийн тулд Firebase тохиргоог эхлээд хийнэ үү.",
        firebaseLoadFailed: "Нэвтэрсэн ч мэдээлэл ачаалж чадсангүй. Firebase тохиргоо болон Firestore дүрмээ шалгана уу.",
        firebaseAuthDisabled: "Firebase Console дээр Email/Password нэвтрэлтийг идэвхжүүлнэ үү.",
        unknownError: "Алдаа гарлаа. Дахин оролдоно уу.",

        savingsTitle: "💰 Миний хуримтлал",
        savingsDesc: "Хуримтлалын зорилгоо багцаар удирдаарай.",
        packageTitle: "Хуримтлалын багц",
        packagePlaceholder: "Шинэ багцын нэр",
        packageAdd: "+ Багц нэмэх",
        packageSelect: "Багцаа сонгоно уу.",
        packageSelectDesc: "Зүүн талаас багцаа сонгоно уу.",
        packageEmpty: "Одоогоор багц байхгүй байна.",
        packageDeleteConfirm: "Энэ багц болон доторх бүх зорилгыг устгах уу?",
        goalTitle: "Хуримтлалын зорилгууд",
        goalAdd: "+ Хуримтлал нэмэх",
        goalNew: "Шинэ хуримтлалын зорилго",
        goalEdit: "Хуримтлалын зорилго засах",
        goalName: "Хуримтлалын нэр",
        goalNamePlaceholder: "Жишээ: Япон аялал",
        goalTarget: "Зорилтот мөнгө (₩)",
        goalCurrent: "Одоогийн хуримтлал (₩)",
        goalStart: "Эхлэх огноо",
        goalEnd: "Зорилтот дуусах огноо",
        goalSave: "Хадгалах",
        goalCancel: "Болих",
        goalEmpty: "Энэ багцад хуримтлалын зорилго алга.",
        goalDeleteConfirm: "Энэ хуримтлалын зорилгыг устгах уу?",
        goalInvalid: "Нэр, мөнгөн дүн, огноог зөв оруулна уу.",
        goalSaved: "Хуримтлалын зорилго хадгалагдлаа.",
        goalDeleted: "Хуримтлалын зорилго устгагдлаа.",
        packageSaved: "Багц нэмэгдлээ.",
        packageDeleted: "Багц устгагдлаа.",
        progress: "Биелэлт",
        remaining: "Үлдсэн мөнгө",
        complete: "Зорилгодоо хүрлээ!",
        start: "Эхлэх",
        end: "Зорилтот өдөр",
        menu: "Хуримтлалын цэс",
        incomeCategory: ["Цалин", "Халаасны мөнгө", "Цагийн ажил", "Тэтгэлэг", "Бусад орлого"],
        expenseCategory: ["Хоол", "Тээвэр", "Дэлгүүр", "Кафе", "Амьдралын зардал", "Утас", "Соёл, амралт", "Боловсрол", "Бусад зарлага"],
        categoryNames: {
            "월급": "Цалин",
            "용돈": "Халаасны мөнгө",
            "아르바이트": "Цагийн ажил",
            "장학금": "Тэтгэлэг",
            "기타 수입": "Бусад орлого",
            "식비": "Хоол",
            "교통비": "Тээвэр",
            "쇼핑": "Дэлгүүр",
            "카페": "Кафе",
            "생활비": "Амьдралын зардал",
            "통신비": "Утас",
            "문화생활": "Соёл, амралт",
            "교육비": "Боловсрол",
            "기타 지출": "Бусад зарлага"
        }
    }
};

// ---- Menu, savings, achievements and receipt texts (ko / en / mn) ----
const extraTranslations = {
    ko: {
        navMenu: "메뉴", navMenuAria: "메인 메뉴", navFinance: "가계부", navSavings: "저축",
        navAchievements: "나의 성과", navReport: "보고서",
        navCalendar: "\uCE98\uB9B0\uB354", calTitle: "\uCE98\uB9B0\uB354", calDesc: "\uB0A0\uC9DC\uBCC4 \uACC4\uD68D\uACFC \uC218\uC785, \uC9C0\uCD9C, \uBA54\uBAA8\uB97C \uAD00\uB9AC\uD558\uC138\uC694.",
        comparisonDetails: "\uC218\uC785 \uBC0F \uC9C0\uCD9C", comparisonOpenMonth: "\uC790\uC138\uD788 \uBCF4\uAE30 \u2192",
        calSelected: "\uC120\uD0DD\uD55C \uB0A0\uC9DC", calAddTitle: "\uC77C\uC815 \uCD94\uAC00", calDate: "\uB0A0\uC9DC", calType: "\uC720\uD615",
        calPlan: "\uACC4\uD68D", calIncome: "\uC608\uC0C1 \uC218\uC785", calBill: "\uC608\uC815 \uC9C0\uCD9C", calNoteType: "\uBA54\uBAA8", calTitleLabel: "\uC81C\uBAA9",
        calAmount: "\uAE08\uC561", calNote: "\uBA54\uBAA8", calReminder: "\uC54C\uB9BC \uC2DC\uAC04", calSave: "\uC800\uC7A5",
        calEnableNotify: "\uBE0C\uB77C\uC6B0\uC800 \uC54C\uB9BC \uD5C8\uC6A9", calEmpty: "\uC774 \uB0A0\uC758 \uC77C\uC815\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.",
        calDelete: "\uC0AD\uC81C", calMonthly: "\uB9E4\uB2EC \uBC18\uBCF5", calDue: "\uC54C\uB9BC", calNotifyOn: "\uBE0C\uB77C\uC6B0\uC800 \uC54C\uB9BC\uC774 \uD5C8\uC6A9\uB418\uC5C8\uC2B5\uB2C8\uB2E4.",
        calNotifyOff: "\uC571\uC744 \uC5F4\uC5B4 \uB454 \uB3D9\uC548 \uC54C\uB9BC\uC744 \uD45C\uC2DC\uD569\uB2C8\uB2E4.", calNotifyDenied: "\uBE0C\uB77C\uC6B0\uC800 \uC124\uC815\uC5D0\uC11C \uC54C\uB9BC\uC744 \uD5C8\uC6A9\uD574 \uC8FC\uC138\uC694.",
        receiptUpload: "영수증 사진 올리기",
        svTitle: "저축 목표", svDesc: "여러 저축 목표를 만들고 각각 금액을 추가하세요.",
        svName: "저축 이름", svStart: "시작일", svEnd: "종료일", svTarget: "목표 금액", svCreate: "+ 저축 만들기",
        acTitle: "나의 성과", acDesc: "목표를 달성한 저축이 여기에 표시됩니다.",
        svDeleteConfirm: "이 저축을 삭제할까요?",
        svEmpty: "아직 저축이 없습니다. 위 양식에서 첫 목표를 만들어 보세요.",
        svDelete: "삭제", svAddAmount: "추가할 금액", svAddBtn: "금액 추가",
        acEmpty: "아직 달성한 저축이 없습니다.", acMemory: "추억", acImageAlt: "저축 사진",
        acNote: "메모", acPhoto: "사진", acSave: "저장", acRemovePhoto: "사진 삭제",
        acCompletedOn: "달성일:", acBack: "뒤로",
        rcReading: "영수증을 읽는 중...",
        rcAmountFound: "금액을 입력했습니다. 저장하기 전에 확인하세요.",
        rcDateMissing: "날짜를 인식하지 못했습니다. 직접 확인하세요.",
        rcNoAmount: "금액을 인식하지 못했습니다. 직접 입력하세요.",
        rcFailed: "이미지를 읽지 못했습니다. 다시 시도하세요."
    },
    en: {
        navMenu: "Menu", navMenuAria: "Main menu", navFinance: "Finance", navSavings: "Savings",
        navAchievements: "My achievements", navReport: "Report",
        navCalendar: "Calendar", calTitle: "Calendar", calDesc: "Keep track of plans, income, bills, and notes for each day.",
        comparisonDetails: "Income and expenses", comparisonOpenMonth: "View details →",
        calSelected: "Selected day", calAddTitle: "Add an entry", calDate: "Date", calType: "Type",
        calPlan: "Plan", calIncome: "Expected income", calBill: "Bill to pay", calNoteType: "Note", calTitleLabel: "Title",
        calAmount: "Amount", calNote: "Note", calReminder: "Reminder time", calSave: "Save",
        calEnableNotify: "Enable browser notifications", calEmpty: "No entries for this day.",
        calDelete: "Delete", calMonthly: "Repeat monthly", calDue: "Reminder", calNotifyOn: "Browser notifications are enabled.",
        calNotifyOff: "Reminders show while the app is open.", calNotifyDenied: "Allow notifications in your browser settings.",
        receiptUpload: "Upload receipt photo",
        svTitle: "Savings goals", svDesc: "Create several savings goals and add money to each one.",
        svName: "Savings name", svStart: "Start date", svEnd: "End date", svTarget: "Target amount", svCreate: "+ Create savings",
        acTitle: "My achievements", acDesc: "Savings that reached their goal appear here.",
        svDeleteConfirm: "Delete this savings goal?",
        svEmpty: "No savings yet. Create your first goal with the form above.",
        svDelete: "Delete", svAddAmount: "Amount to add", svAddBtn: "Add money",
        acEmpty: "No completed savings yet.", acMemory: "Memory", acImageAlt: "savings photo",
        acNote: "Note", acPhoto: "Photo", acSave: "Save", acRemovePhoto: "Remove photo",
        acCompletedOn: "Completed on:", acBack: "Back",
        rcReading: "Reading receipt...",
        rcAmountFound: "Amount filled in. Please check before saving.",
        rcDateMissing: "Could not recognize the date. Please check it manually.",
        rcNoAmount: "Could not recognize the amount. Please enter it manually.",
        rcFailed: "Could not read the image. Please try again."
    },
    mn: {
        navMenu: "Цэс", navMenuAria: "Үндсэн цэс", navFinance: "Санхүү", navSavings: "Хуримтлал",
        navAchievements: "Миний олсон амжилт", navReport: "Тайлан",
        navCalendar: "\u041A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C", calTitle: "\u041A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C", calDesc: "\u04E8\u0434\u04E9\u0440 \u0431\u04AF\u0440\u0438\u0439\u043D \u0442\u04E9\u043B\u04E9\u0432\u043B\u04E9\u0433\u04E9\u04E9, \u043E\u0440\u043B\u043E\u0433\u043E, \u0442\u04E9\u043B\u0431\u04E9\u0440, \u0442\u044D\u043C\u0434\u044D\u0433\u043B\u044D\u043B\u044D\u044D \u0445\u04E9\u0442\u043B\u04E9\u04E9\u0440\u044D\u0439.",
        comparisonDetails: "\u041E\u0440\u043B\u043E\u0433\u043E \u0431\u0430 \u0437\u0430\u0440\u043B\u0430\u0433\u0430", comparisonOpenMonth: "\u0414\u044D\u043B\u0433\u044D\u0440\u044D\u043D\u0433\u04AF\u0439 \u0445\u0430\u0440\u0430\u0445 \u2192",
        calSelected: "\u0421\u043E\u043D\u0433\u043E\u0441\u043E\u043D \u04E9\u0434\u04E9\u0440", calAddTitle: "\u04E8\u0434\u0440\u0438\u0439\u043D \u0431\u0438\u0447\u043B\u044D\u0433 \u043D\u044D\u043C\u044D\u0445", calDate: "\u04E8\u0434\u04E9\u0440", calType: "\u0422\u04E9\u0440\u04E9\u043B",
        calPlan: "\u0422\u04E9\u043B\u04E9\u0432\u043B\u04E9\u0433\u04E9\u04E9", calIncome: "\u041E\u0440\u043E\u0445 \u043E\u0440\u043B\u043E\u0433\u043E", calBill: "\u0422\u04E9\u043B\u04E9\u0445 \u0442\u04E9\u043B\u0431\u04E9\u0440", calNoteType: "\u0422\u044D\u043C\u0434\u044D\u0433\u043B\u044D\u043B", calTitleLabel: "\u041D\u044D\u0440",
        calAmount: "\u0414\u04AF\u043D", calNote: "\u0422\u044D\u043C\u0434\u044D\u0433\u043B\u044D\u043B", calReminder: "\u0421\u0430\u043D\u0443\u0443\u043B\u0430\u0445 \u0446\u0430\u0433", calSave: "\u0425\u0430\u0434\u0433\u0430\u043B\u0430\u0445",
        calEnableNotify: "\u0411\u0440\u0430\u0443\u0437\u0435\u0440\u044B\u043D \u0441\u0430\u043D\u0443\u0443\u043B\u0433\u0430 \u0437\u04E9\u0432\u0448\u04E9\u04E9\u0440\u04E9\u0445", calEmpty: "\u042D\u043D\u044D \u04E9\u0434\u0440\u0438\u0439\u043D \u0431\u0438\u0447\u043B\u044D\u0433 \u0430\u043B\u0433\u0430.",
        calDelete: "\u0423\u0441\u0442\u0433\u0430\u0445", calMonthly: "\u0421\u0430\u0440 \u0431\u04AF\u0440 \u0434\u0430\u0432\u0442\u0430\u0445", calDue: "\u0421\u0430\u043D\u0443\u0443\u043B\u0433\u0430", calNotifyOn: "\u0411\u0440\u0430\u0443\u0437\u0435\u0440\u044B\u043D \u0441\u0430\u043D\u0443\u0443\u043B\u0433\u0430 \u0438\u0434\u044D\u0432\u0445\u0436\u0438\u043B\u043B\u044D\u044D.",
        calNotifyOff: "\u0410\u043F\u043F \u043D\u044D\u044D\u043B\u0442\u0442\u044D\u0439 \u0431\u0430\u0439\u0445 \u04AF\u0435\u0434 \u0441\u0430\u043D\u0443\u0443\u043B\u0433\u0430 \u0445\u0430\u0440\u0443\u0443\u043B\u043D\u0430.", calNotifyDenied: "\u0411\u0440\u0430\u0443\u0437\u0435\u0440\u044B\u043D \u0442\u043E\u0445\u0438\u0440\u0433\u043E\u043E\u043D\u0434 \u0441\u0430\u043D\u0443\u0443\u043B\u0433\u044B\u0433 \u0437\u04E9\u0432\u0448\u04E9\u04E9\u0440\u04E9\u04E9\u0440\u044D\u0439.",
        receiptUpload: "Баримтын зураг оруулах",
        svTitle: "Хуримтлалын зорилго", svDesc: "Олон хуримтлалын зорилго үүсгээд, нэг бүрт мөнгө нэмээрэй.",
        svName: "Хуримтлалын нэр", svStart: "Эхлэх өдөр", svEnd: "Дуусах өдөр", svTarget: "Зорилтот дүн", svCreate: "+ Хуримтлал үүсгэх",
        acTitle: "Миний олсон амжилт", acDesc: "Зорилгоо биелүүлсэн хуримтлалууд энд харагдана.",
        svDeleteConfirm: "Энэ хуримтлалыг устгах уу?",
        svEmpty: "Одоогоор хуримтлал алга. Дээрх маягтаар эхний зорилгоо үүсгээрэй.",
        svDelete: "Устгах", svAddAmount: "Нэмэх мөнгө", svAddBtn: "Мөнгө нэмэх",
        acEmpty: "Одоогоор биелүүлсэн хуримтлал алга.", acMemory: "Дурсамж", acImageAlt: "хуримтлалын зураг",
        acNote: "Тэмдэглэл", acPhoto: "Зураг", acSave: "Хадгалах", acRemovePhoto: "Зургийг арилгах",
        acCompletedOn: "Биелүүлсэн өдөр:", acBack: "Буцах",
        rcReading: "Баримтыг уншиж байна...",
        rcAmountFound: "Дүнг автоматаар бөглөлөө. Хадгалахаас өмнө шалгаарай.",
        rcDateMissing: "Огноог таньж чадсангүй, гараар шалгаарай.",
        rcNoAmount: "Дүнг таньж чадсангүй. Гараар оруулна уу.",
        rcFailed: "Зургийг уншиж чадсангүй. Дахин оролдоорой."
    }
};
Object.keys(extraTranslations).forEach(code => Object.assign(translations[code], extraTranslations[code]));
const introTranslations = {
    ko: {
        navIntro: "\uc18c\uac1c",
        introKicker: "\uc218\uc785\uacfc \uc9c0\ucd9c\uc744 \ud55c\ub208\uc5d0",
        introTitle: "S&B Smart Budget \uc18c\uac1c",
        introDesc: "S&B Smart Budget\uc740 \uc77c\uc0c1\uc801\uc778 \uc218\uc785\uacfc \uc9c0\ucd9c\uc744 \uae30\ub85d\ud558\uace0, \uc6d4\ubcc4 \uc608\uc0b0\uacfc \uc800\ucd95 \ubaa9\ud45c\ub97c \uad00\ub9ac\ud558\ub294 \uac1c\uc778 \uae08\uc735 \uc6f9 \uc571\uc785\ub2c8\ub2e4.",
        introTransactionsTitle: "\uc218\uc785\uacfc \uc9c0\ucd9c \uae30\ub85d",
        introTransactionsDesc: "\uae08\uc561, \ub0a0\uc9dc, \ubd84\ub958\ub97c \uc785\ub825\ud558\uace0 \uc120\ud0dd\ud55c \ub2ec\uc758 \ud569\uacc4\uc640 \ub0b4\uc5ed\uc744 \ud655\uc778\ud558\uc138\uc694. \uc601\uc218\uc99d \uc0ac\uc9c4\uc744 \ucca8\ubd80\ud574 \uc9c0\ucd9c\uc744 \uae30\ub85d\ud560 \uc218 \uc788\uace0, \uc571\uc774 \uc778\uc2dd\ud55c \uae08\uc561\uacfc \ub0a0\uc9dc\ub97c \uc800\uc7a5 \uc804\uc5d0 \ud655\uc778\ud574 \uc218\uc815\ud558\uba74 \ub429\ub2c8\ub2e4.",
        introSavingsTitle: "\uc800\ucd95 \ubaa9\ud45c",
        introSavingsDesc: "\uc774\ub984, \uae30\uac04, \ubaa9\ud45c \uae08\uc561\uc744 \uc815\ud558\uace0 \uc800\ucd95 \uc9c4\ud589 \uc0c1\ud669\uc744 \ud655\uc778\ud560 \uc218 \uc788\uc2b5\ub2c8\ub2e4.",
        introCalendarTitle: "\uc77c\uc815\uacfc \uc54c\ub9bc",
        introCalendarDesc: "\ub0a0\uc9dc\ubcc4 \uacc4\ud68d, \uc608\uc0c1 \uc218\uc785, \ub0a9\ubd80\ud560 \uae08\uc561\uacfc \uba54\ubaa8\ub97c \uae30\ub85d\ud560 \uc218 \uc788\uc2b5\ub2c8\ub2e4.",
        introReportsTitle: "\uc6d4\ubcc4 \ubd84\uc11d",
        introReportsDesc: "\uc9c0\ub09c\ub2ec\uacfc \ube44\uad50\ud558\uace0 \uc9c0\ucd9c \ud56d\ubaa9\ubcc4 \ud604\ud669\uc744 \uc0b4\ud3b4\ubcfc \uc218 \uc788\uc2b5\ub2c8\ub2e4.",
        introAchievementTitle: "\uc644\uc131\ud55c \ubaa9\ud45c\ubaa9\ub85d",
        introAchievementDesc: "\uc800\ucd95 \ubaa9\ud45c\ub97c \ub2ec\uc131\ud558\uba74 \ub0b4 \uc131\uacfc\uc5d0 \uc790\ub3d9\uc73c\ub85c \ub4f1\ub85d\ub429\ub2c8\ub2e4. \uc644\uc131\ud55c \ubaa9\ud45c\ub97c \uc5f4\uc5b4 \uc0ac\uc9c4\uacfc \uba54\ubaa8\ub97c \ub0a8\uae30\uace0, \ubaa9\ud45c \uae08\uc561 \uae30\uc900\uc73c\ub85c \uc815\ub82c\ud574 \ud544\uc694\ud560 \ub54c\ub9c8\ub2e4 \ub2e4\uc2dc \ubcf4\uba70 \ub3d9\uae30\ub205\uc744\ubc1b\uc744 \uc218 \uc788\uc5b4\uc694.",
        introDifferenceTitle: "\ubaa9\ud45c \ub2ec\uc131\uc744 \uc990\uac70\uc6b4 \uae30\uc5b5\uc73c\ub85c",
        introDifferenceDesc: "\uc5ec\ub7ec \uac1c\uc758 \ubaa9\ud45c\ub97c \ud568\uaed8 \ucd94\uc801\ud558\uace0 \ub3c8\uc744 \ub354\ud574 \uac00\uba70 \ud558\ub098\uc529 \uc644\uc131\ud574 \ubcf4\uc138\uc694. \uc774\ubbf8 \uc774\ub8ec \uc77c\uc744 \uc0ac\uc9c4\uacfc \uae30\ub85d\uc73c\ub85c \ub0a8\uae30\uba74 \ub2e4\uc74c \ubaa9\ud45c\ub97c \uc2dc\uc791\ud558\ub294 \uc77c\ub3c4 \ud558\ub098\uc758 \uc7ac\ubbf8\uc788\ub294 \ub3c4\uc804\ucc98\ub7fc \ub290\uaef4\uc9c8 \uc218 \uc788\uc5b4\uc694.",
        introHowTitle: "\ubaa9\ud45c\ub97c \ud558\ub098\uc529 \uc774\ub8e8\ub294 \ubc29\ubc95",
        introHowOne: "\uc774\ub984, \uae30\ud55c, \ubaa9\ud45c \uae08\uc561\uc744 \uc124\uc815\ud574 \ud558\ub098 \uc774\uc0c1\uc758 \uc800\ucd95 \ubaa9\ud45c\ub97c \ub9cc\ub4ed\ub2c8\ub2e4.",
        introHowTwo: "\uc2dc\uac04\uc774 \uc9c0\ub098\uba70 \uc800\ucd95\uc561\uc744 \ucd94\uac00\ud558\uace0 \uac01 \ubaa9\ud45c\uc758 \uc9c4\ud589 \uc0c1\ud669\uc744 \ud655\uc778\ud569\ub2c8\ub2e4.",
        introHowThree: "\ubaa9\ud45c\ub97c \ub2ec\uc131\ud558\uba74 \ub0b4 \uc131\uacfc\uc5d0\uc11c \ud574\ub2f9 \ubaa9\ud45c\ub97c \uc5f4\uace0, \uc774\ub8ec \uc77c\uc744 \uc0ac\uc9c4\uacfc \uba54\ubaa8\ub85c \ub0a8\uae41\ub2c8\ub2e4.",
        introStorage: "\ub4f1\ub85d\ud55c \uac70\ub798\uc640 \uacc4\ud68d\uc740 \ud604\uc7ac \uc0ac\uc6a9 \uc911\uc778 \ube0c\ub77c\uc6b0\uc800\uc758 \uc800\uc7a5 \uacf5\uac04\uc5d0 \ubcf4\uad00\ub429\ub2c8\ub2e4."
    },
    en: {
        navIntro: "Introduction",
        introKicker: "Your everyday finances, in one place",
        introTitle: "About S&B Smart Budget",
        introDesc: "S&B Smart Budget is a personal finance web app for recording income and expenses, tracking monthly totals, and planning savings goals.",
        introTransactionsTitle: "Track income and expenses",
        introTransactionsDesc: "Record amounts, dates, and categories, then review the totals and transactions for a selected month. You can attach a receipt photo to an expense; check and adjust the amount and date recognized from it before saving.",
        introSavingsTitle: "Set savings goals",
        introSavingsDesc: "Create goals with a name, timeframe, and target amount, then track your progress.",
        introCalendarTitle: "Plan your days",
        introCalendarDesc: "Keep daily plans, expected income, bills, notes, and reminders together.",
        introReportsTitle: "Review your spending",
        introReportsDesc: "Compare months and see how your expenses are divided by category.",
        introAchievementTitle: "Save your completed goals",
        introAchievementDesc: "When you complete a savings goal, it moves automatically to My Achievements. Open it to add a photo and note about what you accomplished. Sort completed goals by target amount and revisit them whenever you need motivation.",
        introDifferenceTitle: "Make progress feel rewarding",
        introDifferenceDesc: "Track several goals at once, add money over time, and turn every finished goal into a memory. Looking back at your photos and notes can make starting the next goal feel like a fun new challenge.",
        introHowTitle: "A simple way to build momentum",
        introHowOne: "Create one or more savings goals with a name, deadline, and target amount.",
        introHowTwo: "Add contributions over time and follow each goal’s progress.",
        introHowThree: "When a goal is complete, find it in My Achievements and save a photo and note about what you achieved.",
        introStorage: "Transactions and plans are stored in this browser on the device you are using."
    },
    mn: {
        navIntro: "\u0422\u0430\u043d\u0438\u043b\u0446\u0443\u0443\u043b\u0433\u0430",
        introKicker: "\u04e8\u0434\u04e9\u0440 \u0442\u0443\u0442\u043c\u044b\u043d \u0441\u0430\u043d\u0445\u04af\u04af\u0433\u044d\u044d \u043d\u044d\u0433 \u0434\u043e\u0440\u043e\u043e\u0441 \u0445\u044f\u043d\u0430\u0430\u0440\u0430\u0439",
        introTitle: "S&B Smart Budget-\u0438\u0439\u043d \u0442\u0430\u043d\u0438\u043b\u0446\u0443\u0443\u043b\u0433\u0430",
        introDesc: "S&B Smart Budget \u043d\u044c \u043e\u0440\u043b\u043e\u0433\u043e, \u0437\u0430\u0440\u043b\u0430\u0433\u0430\u0430 \u0431\u04af\u0440\u0442\u0433\u044d\u0436, \u0441\u0430\u0440\u044b\u043d \u0442\u04e9\u0441\u04e9\u0432 \u0431\u043e\u043b\u043e\u043d \u0445\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0445\u044f\u043d\u0430\u0445\u0430\u0434 \u0442\u0443\u0441\u043b\u0430\u0445 \u0445\u0443\u0432\u0438\u0439\u043d \u0441\u0430\u043d\u0445\u04af\u04af\u0433\u0438\u0439\u043d \u0432\u0435\u0431 \u0430\u043f\u043f \u044e\u043c.",
        introTransactionsTitle: "\u041e\u0440\u043b\u043e\u0433\u043e, \u0437\u0430\u0440\u043b\u0430\u0433\u0430\u0430 \u0431\u04af\u0440\u0442\u0433\u044d\u0445",
        introTransactionsDesc: "\u0414\u04af\u043d, \u043e\u0433\u043d\u043e\u043e, \u0430\u043d\u0433\u0438\u043b\u043b\u0430\u0430 \u043e\u0440\u0443\u0443\u043b\u0430\u0430\u0434 \u0441\u043e\u043d\u0433\u043e\u0441\u043e\u043d \u0441\u0430\u0440\u044b\u043d \u043d\u0438\u0439\u043b\u0431\u044d\u0440 \u0431\u043e\u043b\u043e\u043d \u0433\u04af\u0439\u043b\u0433\u044d\u044d\u0433\u044d\u044d \u0445\u0430\u0440\u0430\u0430\u0440\u0430\u0439. \u0417\u0430\u0440\u043b\u0430\u0433\u0430\u0430 \u0431\u04af\u0440\u0442\u0433\u044d\u0445\u0434\u044d\u044d \u0431\u0430\u0440\u0438\u043c\u0442\u044b\u043d \u0437\u0443\u0440\u0433\u0430\u0430 \u043e\u0440\u0443\u0443\u043b\u0436, \u0442\u04af\u04af\u043d\u044d\u044d\u0441 \u0442\u0430\u043d\u0438\u0433\u0434\u0441\u0430\u043d \u04af\u043d\u044d, \u043e\u0433\u043d\u043e\u043e\u0433 \u0445\u0430\u0434\u0433\u0430\u043b\u0430\u0445\u044b\u043d \u04e9\u043c\u043d\u04e9 \u0448\u0430\u043b\u0433\u0430\u0436 \u0437\u0430\u0441\u0430\u0430\u0440\u0430\u0439.",
        introSavingsTitle: "\u0425\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e",
        introSavingsDesc: "\u041d\u044d\u0440, \u0445\u0443\u0433\u0430\u0446\u0430\u0430, \u0437\u043e\u0440\u0438\u043b\u0442\u043e\u0442 \u0434\u04af\u043d\u0433\u044d\u044d \u0442\u043e\u0445\u0438\u0440\u0443\u0443\u043b\u0436, \u0445\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u044f\u0432\u0446\u0430\u0430 \u0445\u044f\u043d\u0430\u0430\u0440\u0430\u0439.",
        introCalendarTitle: "\u0422\u04e9\u043b\u04e9\u0432\u043b\u04e9\u0433\u04e9\u04e9 \u0431\u0430 \u0441\u0430\u043d\u0443\u0443\u043b\u0433\u0430",
        introCalendarDesc: "\u04e8\u0434\u04e9\u0440 \u0431\u04af\u0440\u0438\u0439\u043d \u0442\u04e9\u043b\u04e9\u0432\u043b\u04e9\u0433\u04e9\u04e9, \u043e\u0440\u043e\u0445 \u043e\u0440\u043b\u043e\u0433\u043e, \u0442\u04e9\u043b\u04e9\u0445 \u0442\u04e9\u043b\u0431\u04e9\u0440, \u0442\u044d\u043c\u0434\u044d\u0433\u043b\u044d\u043b\u044d\u044d \u043d\u044d\u0433 \u0434\u043e\u0440 \u0445\u0430\u0434\u0433\u0430\u043b\u0430\u0430\u0440\u0430\u0439.",
        introReportsTitle: "\u0421\u0430\u0440\u044b\u043d \u0442\u043e\u0439\u043c",
        introReportsDesc: "\u0421\u0430\u0440\u0443\u0443\u0434\u0430\u0430 \u0445\u0430\u0440\u044c\u0446\u0443\u0443\u043b\u0436, \u0437\u0430\u0440\u043b\u0430\u0433\u0430\u0430 \u0430\u043d\u0433\u0438\u043b\u0430\u043b \u0442\u0443\u0441 \u0431\u04af\u0440\u044d\u044d\u0440 \u043d\u044c \u0445\u0430\u0440\u0430\u0430\u0440\u0430\u0439.",
        introAchievementTitle: "\u0411\u0438\u0435\u043b\u04af\u04af\u043b\u0441\u044d\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0434\u0443\u0440\u0441\u0430\u043c\u0436 \u0431\u043e\u043b\u0433\u043e\u043d \u0445\u0430\u0434\u0433\u0430\u043b\u0430\u0445",
        introAchievementDesc: "\u0425\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0431\u0438\u0435\u043b\u04af\u04af\u043b\u0431\u044d\u043b \u201c\u041c\u0438\u043d\u0438\u0439 \u043e\u043b\u0441\u043e\u043d \u0430\u043c\u0436\u0438\u043b\u0442\u201d \u0445\u044d\u0441\u044d\u0433\u0442 \u0430\u0432\u0442\u043e\u043c\u0430\u0442\u0430\u0430\u0440 \u0448\u0438\u043b\u0436\u0438\u043d\u044d. \u0417\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u043d\u044d\u044d\u0436 \u0437\u0443\u0440\u0430\u0433, \u0442\u044d\u043c\u0434\u044d\u0433\u043b\u044d\u043b \u043d\u044d\u043c\u044d\u044d\u0440\u044d\u0439. \u0411\u0438\u0435\u043b\u04af\u04af\u043b\u0441\u044d\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u0443\u0443\u0434\u0430\u0430 \u0437\u043e\u0440\u0438\u043b\u0442\u043e\u0442 \u0434\u04af\u043d\u0433\u044d\u044d\u0440 \u043d\u044c \u044d\u0440\u044d\u043c\u0431\u044d\u043b\u0436, \u04e9\u04e9\u0440\u0438\u0439\u043d \u0430\u0445\u0438\u0446\u044b\u0433\u0430\u0430 \u0434\u0430\u0445\u0438\u043d \u0445\u0430\u0440\u0436 \u0443\u0440\u0430\u043c \u0430\u0432\u0430\u0430\u0440\u0430\u0439.",
        introDifferenceTitle: "\u0410\u0445\u0438\u0446\u0430\u0430 \u0443\u0440\u0430\u043c\u0442\u0430\u0439 \u0434\u0443\u0440\u0441\u0430\u043c\u0436 \u0431\u043e\u043b\u0433\u043e\u0445",
        introDifferenceDesc: "\u041e\u043b\u043e\u043d \u0445\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0437\u044d\u0440\u044d\u0433 \u0445\u044f\u043d\u0430\u0436, \u0431\u043e\u043b\u043e\u043c\u0436\u0438\u0439\u043d\u0445\u043e\u043e\u043e\u0440 \u043c\u04e9\u043d\u0433\u04e9 \u043d\u044d\u043c\u044d\u043d \u044f\u0432\u0441\u0430\u0430\u0440 \u043d\u044d\u0433 \u043d\u044d\u0433\u044d\u044d\u0440 \u043d\u044c \u0431\u0438\u0435\u043b\u04af\u04af\u043b\u044d\u044d\u0440\u044d\u0439. \u0411\u0438\u0435\u043b\u04af\u04af\u043b\u0441\u044d\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0437\u0443\u0440\u0430\u0433, \u0442\u044d\u043c\u0434\u044d\u0433\u043b\u044d\u043b\u044d\u044d\u0440\u044d\u044d \u0445\u0430\u0434\u0433\u0430\u043b\u0430\u0430\u0434 \u0445\u0430\u0440\u0430\u0445 \u043d\u044c \u0434\u0430\u0440\u0430\u0430\u0447\u0438\u0439\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u044d\u0445\u043b\u04af\u04af\u043b\u044d\u0445\u0438\u0439\u0433 \u0431\u044f\u0446\u0445\u0430\u043d \u0442\u043e\u0433\u043b\u043e\u043e\u043c \u0448\u0438\u0433 \u0445\u04e9\u0433\u0436\u0438\u043b\u0442\u044d\u0439 \u0431\u043e\u043b\u0433\u043e\u043d\u043e.",
        introHowTitle: "\u0417\u043e\u0440\u0438\u043b\u0433\u043e\u043e \u0430\u043b\u0445\u0430\u043c \u0430\u043b\u0445\u0430\u0430\u0440 \u0431\u0438\u0435\u043b\u04af\u04af\u043b\u044d\u0445 \u043d\u044c",
        introHowOne: "\u041d\u044d\u0440, \u0445\u0443\u0433\u0430\u0446\u0430\u0430, \u0437\u043e\u0440\u0438\u043b\u0442\u043e\u0442 \u0434\u04af\u043d\u0433\u044d\u044d \u0442\u043e\u0445\u0438\u0440\u0443\u0443\u043b\u0436 \u043d\u044d\u0433 \u044d\u0441\u0432\u044d\u043b \u0445\u044d\u0434 \u0445\u044d\u0434\u044d\u043d \u0445\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u044b\u043d \u0437\u043e\u0440\u0438\u043b\u0433\u043e \u04af\u04af\u0441\u0433\u044d\u044d\u0440\u044d\u0439.",
        introHowTwo: "\u0425\u0443\u0440\u0438\u043c\u0442\u043b\u0430\u043b\u0434\u0430\u0430 \u043c\u04e9\u043d\u0433\u04e9 \u043d\u044d\u043c\u044d\u044d\u0434 \u0437\u043e\u0440\u0438\u043b\u0433\u043e \u0431\u04af\u0440\u0438\u0439\u043d\u0445\u044d\u044d \u044f\u0432\u0446\u044b\u0433 \u0445\u044f\u043d\u0430\u0430\u0440\u0430\u0439.",
        introHowThree: "\u0411\u0438\u0435\u043b\u044d\u044d\u0434 \u201c\u041c\u0438\u043d\u0438\u0439 \u043e\u043b\u0441\u043e\u043d \u0430\u043c\u0436\u0438\u043b\u0442\u201d \u0445\u044d\u0441\u0433\u044d\u044d\u0441 \u0437\u0443\u0440\u0430\u0433, \u0442\u044d\u043c\u0434\u044d\u0433\u043b\u044d\u043b \u043d\u044d\u043c\u044d\u044d\u0440\u044d\u0439.",
        introStorage: "\u0411\u04af\u0440\u0442\u0433\u044d\u0441\u044d\u043d \u0433\u04af\u0439\u043b\u0433\u044d\u044d, \u0442\u04e9\u043b\u04e9\u0432\u043b\u04e9\u0433\u04e9\u04e9 \u044d\u043d\u044d \u0442\u04e9\u0445\u04e9\u04e9\u0440\u04e9\u043c\u0436\u0438\u0439\u043d \u043e\u0434\u043e\u043e\u0433\u0438\u0439\u043d \u0445\u04e9\u0442\u0447\u0438\u0439\u043d \u0441\u0430\u043d\u0430\u0445 \u043e\u0439\u0434 \u0445\u0430\u0434\u0433\u0430\u043b\u0430\u0433\u0434\u0430\u043d\u0430."
    }
};
Object.keys(introTranslations).forEach(code => Object.assign(translations[code], introTranslations[code]));

function t(key) {
    return translations[language]?.[key] ?? translations.ko[key] ?? key;
}

// =====================================
// 4. DATE AND MONEY
// =====================================

function formatMoney(value) {
    return new Intl.NumberFormat(
        language === "mn" ? "mn-MN" :
        language === "en" ? "en-US" : "ko-KR",
        {
            style: "currency",
            currency: "KRW",
            maximumFractionDigits: 0
        }
    ).format(Number(value) || 0);
}

function formatDate(value) {
    return value || "";
}

function monthKey(date) {
    return String(date || "").slice(0, 7);
}

function previousMonthKey(month) {
    const [year, number] = month.split("-").map(Number);
    const date = new Date(year, number - 2, 1);

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthTransactions(month) {
    return transactions.filter(item => monthKey(item.date) === month);
}

function monthTotals(month) {
    const list = monthTransactions(month);

    const income = list
        .filter(item => item.type === "income")
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    const expense = list
        .filter(item => item.type === "expense")
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    return {
        income,
        expense,
        balance: income - expense
    };
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// =====================================
// 5. LANGUAGE
// =====================================

function applyLanguage() {
    document.documentElement.lang = language;

    document.querySelectorAll("[data-i18n]").forEach(element => {
        const key = element.dataset.i18n;
        if (translations[language]?.[key] !== undefined) {
            element.textContent = t(key);
        }
    });

    document.querySelectorAll("[data-i18n-aria]").forEach(element => {
        element.setAttribute("aria-label", t(element.dataset.i18nAria));
    });
    updateSectionMenuLabel();

    $("languageSelect").value = language;
    $("languageSelectAuth").value = language;

    amountInput.placeholder =
        language === "ko" ? "금액을 입력하세요." :
        language === "en" ? "Enter amount" : "Мөнгөн дүн оруулна уу";

    descriptionInput.placeholder =
        language === "ko" ? "내용을 입력하세요." :
        language === "en" ? "Enter description" : "Тайлбар оруулна уу";

    emailInput.placeholder =
        language === "ko" ? "이메일을 입력하세요." :
        language === "en" ? "Enter your email" : "Имэйл хаягаа оруулна уу";

    passwordInput.placeholder =
        language === "ko" ? "비밀번호를 입력하세요." :
        language === "en" ? "Enter your password" : "Нууц үгээ оруулна уу";

    confirmPasswordInput.placeholder =
        language === "ko" ? "비밀번호를 다시 입력하세요." :
        language === "en" ? "Confirm your password" : "Нууц үгээ дахин оруулна уу";

    updateAuthMode();
    updateCategories();
    renderAll();
    refreshTranslatedStatuses();
}

function refreshTranslatedStatuses() {
    const receiptKeys = receiptScanStatus.dataset.translationKeys;
    if (receiptKeys) {
        const suffix = receiptScanStatus.dataset.statusSuffix || "";
        receiptScanStatus.textContent = receiptKeys.split(" ").map(t).join(" ") + suffix;
    }
    const calendarStatus = $("calendarStatus");
    const calendarKey = calendarStatus.dataset.translationKey;
    if (calendarKey) {
        const title = calendarStatus.dataset.reminderTitle || "";
        calendarStatus.textContent = t(calendarKey) + (title ? ": " + title : "");
    }
    const reminderTitle = $("calendarReminderToast").dataset.reminderTitle;
    if (reminderTitle) $("calendarReminderToast").textContent = t("calDue") + ": " + reminderTitle;
}

function changeLanguage(value) {
    if (!translations[value]) return;

    language = value;
    localStorage.setItem("sb_language", language);
    applyLanguage();
}

$("languageSelect").addEventListener("change", event => {
    changeLanguage(event.target.value);
});

$("languageSelectAuth").addEventListener("change", event => {
    changeLanguage(event.target.value);
});

// =====================================
// 6. AUTH
// =====================================

loginTab.addEventListener("click", () => {
    isSignup = false;
    updateAuthMode();
});

signupTab.addEventListener("click", () => {
    isSignup = true;
    updateAuthMode();
});

function updateAuthMode() {
    loginTab.classList.toggle("active", !isSignup);
    signupTab.classList.toggle("active", isSignup);

    confirmPasswordBox.classList.toggle("hidden", !isSignup);
    confirmPasswordInput.required = isSignup;

    authSubmit.textContent = isSignup ? t("signup") : t("login");
    authMessage.textContent = "";
}

function getAuthError(error) {
    const map = {
        "auth/email-already-in-use": "emailUsed",
        "auth/invalid-email": "invalidEmail",
        "auth/weak-password": "weakPassword",
        "auth/invalid-credential": "invalidCredential",
        "auth/user-not-found": "userNotFound",
        "auth/wrong-password": "wrongPassword",
        "auth/too-many-requests": "tooMany",
        "auth/network-request-failed": "network",
        "auth/operation-not-allowed": "firebaseAuthDisabled",
        "auth/invalid-api-key": "firebaseSetupNeeded",
        "auth/unauthorized-domain": "firebaseSetupNeeded",
        "auth/configuration-not-found": "firebaseSetupNeeded"
    };

    return t(map[error.code] || "unknownError");
}

authForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    authSubmit.disabled = true;
    authMessage.textContent = "";

    try {
        if (isSignup) {
            if (password !== confirmPasswordInput.value) throw new Error("passwordMismatch");
            if (firebaseConfigured) {
                await createUserWithEmailAndPassword(firebaseAuth, email, password);
            } else {
                const user = await createLocalAccount(email, password);
                applyLocalUser(user);
            }
            authMessage.textContent = t("signupSuccess");
        } else {
            if (firebaseConfigured) {
                await signInWithEmailAndPassword(firebaseAuth, email, password);
            } else {
                const user = await signInLocalAccount(email, password);
                applyLocalUser(user);
            }
            authMessage.textContent = t("loginSuccess");
        }
        authForm.reset();
        updateAuthMode();
    } catch (error) {
        authMessage.textContent = error.message === "passwordMismatch"
            ? t("passwordMismatch")
            : getAuthError(error);
    } finally {
        authSubmit.disabled = false;
    }
});

const LOCAL_ACCOUNTS_KEY = "sb_local_accounts_v1";
const LOCAL_SESSION_KEY = "sb_local_session_v1";

function localCollectionKey(uid, name) {
    return `sb_local_${uid}_${name}_v1`;
}

function remoteCollectionRef(uid, name) {
    return collection(firestore, "users", uid, "collections", name, "records");
}

function readLocalCollection(uid, name) {
    if (firebaseConfigured) {
        const cached = remoteCollectionCache.get(`${uid}:${name}`);
        if (cached) return cached;
    }

    try {
        const value = JSON.parse(localStorage.getItem(localCollectionKey(uid, name)) || "[]");
        return Array.isArray(value) ? value : [];
    } catch (error) {
        console.error("Could not read local data:", error);
        return [];
    }
}

function writeLocalCollection(uid, name, records) {
    // Keep a device copy even when Firebase is enabled, so a quick close or
    // a temporary network failure cannot make recent changes disappear.
    try {
        localStorage.setItem(localCollectionKey(uid, name), JSON.stringify(records));
    } catch (error) {
        console.error("Could not save the device backup:", error);
        if (!firebaseConfigured) throw error;
    }

    if (firebaseConfigured) {
        const key = `${uid}:${name}`;
        const previous = remoteCollectionCache.get(key) || [];
        remoteCollectionCache.set(key, records);

        void syncRemoteCollection(uid, name, previous, records).catch(error => {
            console.error("Could not sync data to Firestore:", error);
            if (currentUser?.uid === uid && appMessage) appMessage.textContent = t("saveFailed");
        });
        return;
    }
}

async function syncRemoteCollection(uid, name, previous, records) {
    const collectionRef = remoteCollectionRef(uid, name);
    const oldRecords = new Map(previous.map(record => [String(record.id), record]));
    const newRecords = new Map(records.map(record => [String(record.id), record]));
    const writes = [];

    for (const [id, record] of newRecords) {
        const oldRecord = oldRecords.get(id);
        if (oldRecord && JSON.stringify(oldRecord) === JSON.stringify(record)) continue;
        const serialized = JSON.stringify(record);
        if (new TextEncoder().encode(serialized).length > 700_000) {
            throw new Error("This record is too large to sync. Choose a smaller image.");
        }
        writes.push(queueRemoteWrite(uid, name, id, () => setDoc(doc(collectionRef, id), record)));
    }

    for (const id of oldRecords.keys()) {
        if (!newRecords.has(id)) {
            writes.push(queueRemoteWrite(uid, name, id, () => deleteDoc(doc(collectionRef, id))));
        }
    }

    await Promise.all(writes);
}

function queueRemoteWrite(uid, name, id, operation) {
    const key = `${uid}:${name}:${id}`;
    const previous = remoteWriteQueue.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(operation);
    remoteWriteQueue.set(key, next);

    return next.then(
        result => {
            if (remoteWriteQueue.get(key) === next) remoteWriteQueue.delete(key);
            return result;
        },
        error => {
            if (remoteWriteQueue.get(key) === next) remoteWriteQueue.delete(key);
            throw error;
        }
    );
}

async function loadRemoteCollections(uid) {
    await Promise.all(firestoreCollections.map(async name => {
        const snapshot = await getDocs(remoteCollectionRef(uid, name));
        const key = `${uid}:${name}`;
        const remoteRecords = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
        let localRecords = [];
        try {
            const stored = JSON.parse(localStorage.getItem(localCollectionKey(uid, name)) || "[]");
            if (Array.isArray(stored)) localRecords = stored;
        } catch (error) {
            console.error("Could not read the device backup:", error);
        }

        // Use the newest copy for each record.  A local save must not be
        // overwritten by an older copy that has not reached Firestore yet.
        const merged = new Map();
        for (const record of remoteRecords) merged.set(String(record.id), record);
        for (const localRecord of localRecords) {
            const id = String(localRecord.id);
            const remoteRecord = merged.get(id);
            if (!remoteRecord ||
                (Number(localRecord.updatedAt) || 0) >= (Number(remoteRecord.updatedAt) || 0)) {
                merged.set(id, localRecord);
            }
        }
        const records = [...merged.values()];
        remoteCollectionCache.set(key, records);
        try {
            localStorage.setItem(localCollectionKey(uid, name), JSON.stringify(records));
        } catch (error) {
            console.error("Could not refresh the device backup:", error);
        }
        await syncRemoteCollection(uid, name, remoteRecords, records);
    }));
}

window.addEventListener("online", async () => {
    if (!firebaseConfigured || !currentUser) return;
    const uid = currentUser.uid;
    try {
        await loadRemoteCollections(uid);
        if (currentUser?.uid !== uid) return;
        applyLocalUser(currentUser);
        appMessage.textContent = "";
    } catch (error) {
        console.error("Could not sync the saved device copy:", error);
    }
});

function newLocalId() {
    return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function addLocalRecord(uid, name, data) {
    const records = readLocalCollection(uid, name);
    const record = { id: newLocalId(), ...data, updatedAt: Date.now() };
    records.push(record);
    writeLocalCollection(uid, name, records);
    return record;
}

function updateLocalRecord(uid, name, id, changes) {
    const records = readLocalCollection(uid, name);
    const index = records.findIndex(record => record.id === id);
    if (index < 0) throw new Error("Local record was not found");
    records[index] = { ...records[index], ...changes, updatedAt: Date.now() };
    writeLocalCollection(uid, name, records);
}

function deleteLocalRecord(uid, name, id) {
    const records = readLocalCollection(uid, name);
    writeLocalCollection(uid, name, records.filter(record => record.id !== id));
}

async function hashPassword(password) {
    if (!globalThis.crypto?.subtle || !globalThis.isSecureContext) {
        const error = new Error("Open this app on localhost or HTTPS to create a local account.");
        error.code = "auth/network-request-failed";
        throw error;
    }
    const bytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readLocalAccounts() {
    try {
        const accounts = JSON.parse(localStorage.getItem(LOCAL_ACCOUNTS_KEY) || "[]");
        return Array.isArray(accounts) ? accounts : [];
    } catch {
        return [];
    }
}

async function createLocalAccount(email, password) {
    const normalizedEmail = email.toLowerCase();
    const accounts = readLocalAccounts();
    if (accounts.some(account => account.email === normalizedEmail)) {
        const error = new Error("Account already exists");
        error.code = "auth/email-already-in-use";
        throw error;
    }
    const user = { uid: newLocalId(), email: normalizedEmail };
    accounts.push({ ...user, passwordHash: await hashPassword(password) });
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
    return user;
}

async function signInLocalAccount(email, password) {
    const normalizedEmail = email.toLowerCase();
    const account = readLocalAccounts().find(item => item.email === normalizedEmail);
    const passwordHash = await hashPassword(password);
    if (!account || account.passwordHash !== passwordHash) {
        const error = new Error("Email or password is incorrect");
        error.code = "auth/invalid-credential";
        throw error;
    }
    const user = { uid: account.uid, email: account.email };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
    return user;
}

function applyLocalUser(user) {
    currentUser = user;
    transactions = user ? readLocalCollection(user.uid, "transactions") : [];
    authSection.classList.toggle("hidden", Boolean(user));
    appSection.classList.toggle("hidden", !user);
    $("userEmail").textContent = user?.email || "";
    renderAll();
}

function startFirebaseSession() {
    onAuthStateChanged(firebaseAuth, async user => {
        if (!user) {
            remoteCollectionCache.clear();
            applyLocalUser(null);
            return;
        }

        const appUser = { uid: user.uid, email: user.email || "" };
        currentUser = appUser;
        try {
            await loadRemoteCollections(user.uid);
            if (firebaseAuth.currentUser?.uid !== user.uid) return;
            applyLocalUser(appUser);
            authMessage.textContent = "";
            checkCalendarReminders();
        } catch (error) {
            console.error("Could not load the Firebase user's data:", error);
            // Keep the signed-in session usable with its device backup.
            remoteCollectionCache.clear();
            applyLocalUser(appUser);
            appMessage.textContent = t("network");
        }
    });
}

function restoreLocalSession() {
    try {
        applyLocalUser(JSON.parse(localStorage.getItem(LOCAL_SESSION_KEY) || "null"));
    } catch {
        localStorage.removeItem(LOCAL_SESSION_KEY);
        applyLocalUser(null);
    }
}

function loadTransactions(uid) {
    transactions = readLocalCollection(uid, "transactions");
    renderAll();
}


// =====================================
// 7. LOCAL DATA COLLECTIONS
// =====================================

// =====================================
// 7. LOCAL DATA COLLECTIONS
// =====================================

// =====================================
// 9. LOCAL SESSION
// =====================================

$("logoutBtn").addEventListener("click", async () => {
    if (!confirm(t("confirmLogout"))) return;
    try {
        if (firebaseConfigured) {
            await signOut(firebaseAuth);
        } else {
            localStorage.removeItem(LOCAL_SESSION_KEY);
            applyLocalUser(null);
        }
    } catch (error) {
        console.error("Could not sign out:", error);
        appMessage.textContent = t("logoutFailed");
    }
});

// =====================================
// 10. CATEGORIES
// =====================================

const categories = {
    income: ["월급", "용돈", "아르바이트", "장학금", "기타 수입"],
    expense: ["식비", "교통비", "쇼핑", "카페", "생활비", "통신비", "문화생활", "교육비", "기타 지출"]
};

function categoryLabel(category) {
    return translations[language].categoryNames[category] || category;
}

function updateCategories() {
    const type = typeInput.value;
    const selected = categories[type];

    categorySelect.innerHTML = selected.map((item, index) => {
        const label = translations[language][
            type === "income" ? "incomeCategory" : "expenseCategory"
        ][index];

        return `<option value="${escapeHTML(item)}">${escapeHTML(label)}</option>`;
    }).join("");
}

function setTransactionType(type) {
    typeInput.value = type;

    incomeBtn.classList.toggle("active-income", type === "income");
    expenseBtn.classList.toggle("active-expense", type === "expense");

    incomeBtn.setAttribute("aria-pressed", String(type === "income"));
    expenseBtn.setAttribute("aria-pressed", String(type === "expense"));

    updateCategories();
}

incomeBtn.addEventListener("click", () => setTransactionType("income"));
expenseBtn.addEventListener("click", () => setTransactionType("expense"));

function setReceiptStatus(keys, suffix = "") {
    const keyList = Array.isArray(keys) ? keys : [keys];
    receiptScanStatus.dataset.translationKeys = keyList.join(" ");
    receiptScanStatus.dataset.statusSuffix = suffix;
    receiptScanStatus.textContent = keyList.map(t).join(" ") + suffix;
}


receiptImageInput.addEventListener("change", async () => {
    const file = receiptImageInput.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
        setReceiptStatus("rcFailed");
        return;
    }
    setTransactionType("expense");
    setReceiptStatus("rcReading");
    try {
        if (!globalThis.Tesseract) throw new Error("OCR library did not load");
        if (!receiptOcrWorker) {
            receiptOcrWorker = await Tesseract.createWorker("kor+eng", 1, {
                logger: progress => {
                    if (progress.status === "recognizing text" && Number.isFinite(progress.progress)) {
                        setReceiptStatus("rcReading", ` ${Math.round(progress.progress * 100)}%`);
                    }
                }
            });
        }
        const result = await receiptOcrWorker.recognize(file);
        const receipt = parseReceiptFields(result.data.text);
        amountInput.value = receipt.amount || "";
        dateInput.value = receipt.date || "";
        const resultKeys = [receipt.amount ? "rcAmountFound" : "rcNoAmount"];
        if (!receipt.date) resultKeys.push("rcDateMissing");
        setReceiptStatus(resultKeys, resultKeys.length > 1 ? " " : "");
    } catch (error) {
        console.error("Receipt OCR failed:", error);
        setReceiptStatus("rcFailed");
    }
});

function parseReceiptFields(text) {
    const lines = String(text || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const totalLabel = /(?:\uD569\uACC4|\uCD1D\uC561|\uACB0\uC81C\s*\uAE08\uC561|\uBC1B\uC744\s*\uAE08\uC561|\uC2B9\uC778\s*\uAE08\uC561|\uCCAD\uAD6C\s*\uAE08\uC561|grand\s*total|total|amount\s*due)/i;
    const amountFromLine = line => (line.match(/\d{1,3}(?:[,\.\s]\d{3})+|\d+/g) || [])
        .map(value => Number(value.replace(/[,\.\s]/g, "")))
        .filter(value => Number.isSafeInteger(value) && value > 0 && value < 1000000000);
    const labeledLines = lines.filter(line => totalLabel.test(line));
    const amountLines = labeledLines.length ? labeledLines : lines.filter(line =>
        /(?:\uC6D0|KRW|WON|\u20A9|\uFFE6)/i.test(line) || /\d{1,3}(?:,\d{3})+/.test(line)
    );
    const amountCandidates = amountLines
        .flatMap(amountFromLine);
    const amount = amountCandidates.length ? Math.max(...amountCandidates) : null;

    const datePatterns = [
        /\b(20\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\b/,
        /\b(\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\b/,
        /(20\d{2})\s*\uB144\s*(\d{1,2})\s*\uC6D4\s*(\d{1,2})\s*\uC77C/
    ];
    let date = "";
    for (const pattern of datePatterns) {
        const match = String(text || "").match(pattern);
        if (!match) continue;
        const year = Number(match[1].length === 2 ? `20${match[1]}` : match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const check = new Date(year, month - 1, day);
        if (check.getFullYear() === year && check.getMonth() === month - 1 && check.getDate() === day) {
            date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            break;
        }
    }
    return { amount, date };
}

function calendarTypeLabel(type) {
    return ({ plan: t("calPlan"), income: t("calIncome"), bill: t("calBill"), note: t("calNoteType") })[type] || type;
}

function calendarDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthlyCalendarOccurrence(entry, targetMonth) {
    if (targetMonth < String(entry.date).slice(0, 7)) return null;
    const [year, month] = targetMonth.split("-").map(Number);
    const day = Number(String(entry.date).slice(8, 10));
    const lastDay = new Date(year, month, 0).getDate();
    const occurrenceDate = targetMonth + "-" + String(Math.min(day, lastDay)).padStart(2, "0");
    if (occurrenceDate < entry.date) return null;
    const time = entry.reminderAt ? String(entry.reminderAt).slice(11, 16) : "";
    return {
        ...entry,
        date: occurrenceDate,
        calendarSourceId: entry.id,
        isMonthlyOccurrence: true,
        remindedAt: (entry.remindedOccurrences || []).includes(occurrenceDate) ? "done" : "",
        reminderAt: time ? occurrenceDate + "T" + time : ""
    };
}

function calendarEntriesForMonth(entries, targetMonth) {
    return entries.flatMap(entry => {
        if (entry.repeatMonthly) {
            const occurrence = monthlyCalendarOccurrence(entry, targetMonth);
            return occurrence ? [occurrence] : [];
        }
        return String(entry.date || "").slice(0, 7) === targetMonth ? [entry] : [];
    });
}

function shiftCalendarMonth(offset) {
    const [year, month] = calendarVisibleMonth.split("-").map(Number);
    const next = new Date(year, month - 1 + offset, 1);
    calendarVisibleMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
    selectedCalendarDate = calendarDateKey(next);
    $("calendarEntryDate").value = selectedCalendarDate;
    renderCalendar();
}

$("calendarRepeatToggle").addEventListener("click", event => {
    const button = event.currentTarget;
    const enabled = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(enabled));
    button.classList.toggle("active", enabled);
});

$("calendarPrev").addEventListener("click", () => shiftCalendarMonth(-1));
$("calendarNext").addEventListener("click", () => shiftCalendarMonth(1));

$("calendarGrid").addEventListener("click", event => {
    const dayButton = event.target.closest("[data-calendar-date]");
    if (!dayButton) return;
    selectedCalendarDate = dayButton.dataset.calendarDate;
    calendarVisibleMonth = selectedCalendarDate.slice(0, 7);
    $("calendarEntryDate").value = selectedCalendarDate;
    editingCalendarEntryId = null;
    $("calendarEntryForm").reset();
    $("calendarRepeatToggle").setAttribute("aria-pressed", "false");
    $("calendarRepeatToggle").classList.remove("active");
    $("calendarEntryDate").value = selectedCalendarDate;
    updateCalendarAmountField();
    renderCalendar();
});

$("calendarEntryType").addEventListener("change", updateCalendarAmountField);

function updateCalendarAmountField() {
    const needsAmount = ["income", "bill"].includes($("calendarEntryType").value);
    $("calendarAmountField").classList.toggle("hidden", !needsAmount);
    $("calendarEntryAmount").required = needsAmount;
}

$("calendarEntryForm").addEventListener("submit", event => {
    event.preventDefault();
    if (!currentUser) return;
    const type = $("calendarEntryType").value;
    const amount = Number($("calendarEntryAmount").value);
    const date = $("calendarEntryDate").value;
    const title = $("calendarEntryTitle").value.trim();
    if (!date || !title || (["income", "bill"].includes(type) && (!Number.isSafeInteger(amount) || amount <= 0))) return;
    const record = {
        date, type, title,
        amount: ["income", "bill"].includes(type) ? amount : null,
        note: $("calendarEntryNote").value.trim(),
        reminderAt: $("calendarEntryReminder").value || "",
        repeatMonthly: $("calendarRepeatToggle").getAttribute("aria-pressed") === "true",
        remindedAt: "", updatedAt: Date.now()
    };
    if (editingCalendarEntryId) {
        updateLocalRecord(currentUser.uid, "sbCalendarEntries", editingCalendarEntryId, record);
    } else {
        addLocalRecord(currentUser.uid, "sbCalendarEntries", { ...record, createdAt: Date.now() });
    }
    selectedCalendarDate = date;
    calendarVisibleMonth = date.slice(0, 7);
    editingCalendarEntryId = null;
    event.target.reset();
    $("calendarRepeatToggle").setAttribute("aria-pressed", "false");
    $("calendarRepeatToggle").classList.remove("active");
    $("calendarEntryDate").value = selectedCalendarDate;
    $("calendarEntryForm").querySelector('[type="submit"]').textContent = t("calSave");
    updateCalendarAmountField();
    renderCalendar();
});

$("calendarDayEntries").addEventListener("click", event => {
    const editButton = event.target.closest("[data-edit-calendar]");
    const deleteButton = event.target.closest("[data-delete-calendar]");
    if (!currentUser || (!editButton && !deleteButton)) return;
    const id = (editButton || deleteButton).dataset[editButton ? "editCalendar" : "deleteCalendar"];
    const entry = readLocalCollection(currentUser.uid, "sbCalendarEntries").find(item => item.id === id);
    if (!entry) return;
    if (deleteButton) {
        deleteLocalRecord(currentUser.uid, "sbCalendarEntries", id);
        if (editingCalendarEntryId === id) editingCalendarEntryId = null;
        renderCalendar();
        return;
    }
    editingCalendarEntryId = id;
    $("calendarEntryDate").value = entry.date;
    $("calendarEntryType").value = entry.type;
    $("calendarEntryTitle").value = entry.title || "";
    $("calendarEntryAmount").value = entry.amount || "";
    $("calendarEntryNote").value = entry.note || "";
    $("calendarEntryReminder").value = entry.reminderAt || "";
    $("calendarRepeatToggle").setAttribute("aria-pressed", String(Boolean(entry.repeatMonthly)));
    $("calendarRepeatToggle").classList.toggle("active", Boolean(entry.repeatMonthly));
    $("calendarEntryForm").querySelector('[type="submit"]').textContent = t("edit");
    updateCalendarAmountField();
    $("calendarEntryForm").scrollIntoView({ behavior: "smooth", block: "center" });
});

function setCalendarStatus(key, reminderTitle = "") {
    const status = $("calendarStatus");
    status.dataset.translationKey = key;
    status.dataset.reminderTitle = reminderTitle;
    status.textContent = t(key) + (reminderTitle ? ": " + reminderTitle : "");
}

function renderCalendar() {
    const locale = language === "mn" ? "mn-MN" : language === "en" ? "en-US" : "ko-KR";
    const [year, month] = calendarVisibleMonth.split("-").map(Number);
    const firstOfMonth = new Date(year, month - 1, 1);
    $("calendarMonthLabel").textContent = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(firstOfMonth);
    const weekdayFormatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
    $("calendarWeekdays").innerHTML = Array.from({ length: 7 }, (_, index) =>
        `<span>${weekdayFormatter.format(new Date(2024, 0, index + 1))}</span>`
    ).join("");

    const savedEntries = currentUser ? readLocalCollection(currentUser.uid, "sbCalendarEntries") : [];
    const entries = calendarEntriesForMonth(savedEntries, calendarVisibleMonth);
    const firstCell = new Date(year, month - 1, 1 - ((firstOfMonth.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, index) => {
        const date = new Date(firstCell.getFullYear(), firstCell.getMonth(), firstCell.getDate() + index);
        const key = calendarDateKey(date);
        const dayEntries = entries.filter(item => item.date === key);
        const markers = dayEntries.slice(0, 4).map(item => `<i class="calendar-marker ${escapeHTML(item.type)}"></i>`).join("");
        return `<button type="button" class="calendar-day ${date.getMonth() !== month - 1 ? "outside-month" : ""} ${key === selectedCalendarDate ? "selected" : ""}" data-calendar-date="${key}" aria-label="${key}, ${dayEntries.length}">
            <span>${date.getDate()}</span><small>${dayEntries.length || ""}</small><span class="calendar-markers">${markers}</span></button>`;
    }).join("");
    $("calendarGrid").innerHTML = days;
    $("calendarSelectedDate").textContent = selectedCalendarDate;
    const dayEntries = entries.filter(item => item.date === selectedCalendarDate)
        .sort((a, b) => (a.reminderAt || "").localeCompare(b.reminderAt || "") || (a.createdAt || 0) - (b.createdAt || 0));
    $("calendarDayEntries").innerHTML = dayEntries.length ? dayEntries.map(item => `
        <article class="calendar-entry-card ${escapeHTML(item.type)}">
            <div class="calendar-entry-main"><span class="calendar-entry-type">${calendarTypeLabel(item.type)}</span>
                <strong>${escapeHTML(item.title)}</strong>
                ${item.amount ? `<b>${item.type === "income" ? "+" : "−"}${formatMoney(item.amount)}</b>` : ""}
                ${item.note ? `<p>${escapeHTML(item.note)}</p>` : ""}
                ${item.reminderAt ? `<small>${t("calReminder")}: ${escapeHTML(item.reminderAt.replace("T", " "))}</small>` : ""}
                ${item.repeatMonthly ? `<small>${t("calMonthly")}</small>` : ""}
            </div>
            <div class="calendar-entry-actions"><button type="button" data-edit-calendar="${escapeHTML(item.calendarSourceId || item.id)}">${t("edit")}</button><button type="button" data-delete-calendar="${escapeHTML(item.calendarSourceId || item.id)}">${t("calDelete")}</button></div>
        </article>`).join("") : `<p class="empty-message">${t("calEmpty")}</p>`;
    if ("Notification" in window && Notification.permission === "granted" && !$("calendarStatus").dataset.translationKey) setCalendarStatus("calNotifyOn");
}

$("calendarNotificationBtn").addEventListener("click", async () => {
    if (!("Notification" in window)) {
        setCalendarStatus("calNotifyOff");
        return;
    }
    try {
        const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
        setCalendarStatus(permission === "granted" ? "calNotifyOn" : "calNotifyDenied");
    } catch {
        setCalendarStatus("calNotifyOff");
    }
});

$("calendarReminderToast").addEventListener("click", () => activateSection("calendarSection"));

function checkCalendarReminders() {
    if (!currentUser) return;
    const records = readLocalCollection(currentUser.uid, "sbCalendarEntries");
    const now = new Date();
    const currentMonth = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    const dueEntries = records.flatMap(item => {
        if (item.repeatMonthly) {
            const occurrence = monthlyCalendarOccurrence(item, currentMonth);
            if (!occurrence || !occurrence.reminderAt || (item.remindedOccurrences || []).includes(occurrence.date)) return [];
            return new Date(occurrence.reminderAt).getTime() <= now.getTime() ? [{ ...occurrence, id: item.id }] : [];
        }
        return item.reminderAt && !item.remindedAt && new Date(item.reminderAt).getTime() <= now.getTime() ? [item] : [];
    });
    for (const entry of dueEntries) {
        const source = records.find(item => item.id === entry.id);
        if (entry.isMonthlyOccurrence && source) {
            const remindedOccurrences = [...(source.remindedOccurrences || []), entry.date];
            updateLocalRecord(currentUser.uid, "sbCalendarEntries", entry.id, { remindedOccurrences });
        } else {
            updateLocalRecord(currentUser.uid, "sbCalendarEntries", entry.id, { remindedAt: new Date().toISOString() });
        }
        const message = t("calDue") + ": " + entry.title;
        setCalendarStatus("calDue", entry.title);
        $("calendarReminderToast").dataset.reminderTitle = entry.title;
        $("calendarReminderToast").textContent = message;
        $("calendarReminderToast").classList.remove("hidden");
        setTimeout(() => $("calendarReminderToast").classList.add("hidden"), 15000);
        if ("Notification" in window && Notification.permission === "granted") {
            new Notification(t("calDue"), { body: entry.title + (entry.note ? " - " + entry.note : "") });
        }
    }
    if (dueEntries.length) renderCalendar();
}

// =====================================
// 11. ADD TRANSACTION
// =====================================

dateInput.value = today;

transactionForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser) return;

    const amount = Number(amountInput.value);
    const type = typeInput.value;
    const category = categorySelect.value;
    const description = descriptionInput.value.trim();
    const date = dateInput.value;

    if (!Number.isSafeInteger(amount) || amount <= 0) {
        alert(t("invalidAmount"));
        return;
    }

    if (
        !description ||
        description.length > 50 ||
        !date ||
        !categories[type].includes(category) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
        alert(t("invalidFields"));
        return;
    }

    const button = transactionForm.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
        addLocalRecord(currentUser.uid, "transactions", {
            type,
            amount,
            category,
            description,
            date,
            createdAt: Date.now()
        });

        loadTransactions(currentUser.uid);
        transactionForm.reset();
        setTransactionType("income");
        dateInput.value = today;

        appMessage.textContent = t("added");
    } catch (error) {
        console.error(error);
        alert(t("saveFailed"));
    } finally {
        button.disabled = false;
    }
});

// =====================================
// 12. DELETE TRANSACTION
// =====================================

transactionList.addEventListener("click", async event => {
    const button = event.target.closest(".delete-btn");

    if (!button || !currentUser) return;

    if (!confirm(t("confirmDelete"))) return;

    button.disabled = true;

    try {
        deleteLocalRecord(currentUser.uid, "transactions", button.dataset.id);
        loadTransactions(currentUser.uid);

        appMessage.textContent = t("deleted");
    } catch (error) {
        console.error(error);
        alert(t("deleteFailed"));
        button.disabled = false;
    }
});

// =====================================
// 13. MONTH NAVIGATION
// =====================================

monthPicker.value = selectedMonth;

monthPicker.addEventListener("change", () => {
    if (!monthPicker.value) return;

    selectedMonth = monthPicker.value;
    renderAll();
});

$("prevMonthBtn").addEventListener("click", () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const date = new Date(year, month - 2, 1);

    selectedMonth =
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

    monthPicker.value = selectedMonth;
    renderAll();
});

$("nextMonthBtn").addEventListener("click", () => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const date = new Date(year, month, 1);

    selectedMonth =
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

    monthPicker.value = selectedMonth;
    renderAll();
});

$("refreshBtn").addEventListener("click", () => {
    renderAll();
    appMessage.textContent = t("saved");
});

// =====================================
// 14. FILTER BUTTONS
// =====================================

document.querySelectorAll(".filter-btn").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".filter-btn").forEach(item => {
            item.classList.remove("active");
            item.setAttribute("aria-pressed", "false");
        });

        button.classList.add("active");
        button.setAttribute("aria-pressed", "true");

        currentFilter = button.dataset.filter;
        renderTransactions();
    });
});

// =====================================
// 15. SUMMARY
// =====================================

function updateSummary() {
    const totals = monthTotals(selectedMonth);

    $("balance").textContent = formatMoney(totals.balance);
    $("totalIncome").textContent = formatMoney(totals.income);
    $("totalExpense").textContent = formatMoney(totals.expense);
}

// =====================================
// 16. TRANSACTION LIST
// =====================================

function renderTransactions() {
    let list = monthTransactions(selectedMonth);

    if (currentFilter !== "all") {
        list = list.filter(item => item.type === currentFilter);
    }

    if (!list.length) {
        transactionList.innerHTML =
            `<p class="empty-message">🌷 ${t("empty")}</p>`;
        return;
    }

    transactionList.innerHTML = list.map(item => {
        const isIncome = item.type === "income";

        return `
            <div class="transaction-item">
                <div class="transaction-info">
                    <div class="transaction-icon ${item.type}">
                        ${isIncome ? "💰" : "🛍️"}
                    </div>

                    <div>
                        <div class="transaction-name">
                            ${escapeHTML(item.description)}
                        </div>

                        <div class="transaction-meta">
                            ${escapeHTML(categoryLabel(item.category))}
                            · ${escapeHTML(formatDate(item.date))}
                        </div>
                    </div>
                </div>

                <div class="transaction-right">
                    <div class="transaction-amount ${isIncome ? "income-text" : "expense-text"}">
                        ${isIncome ? "+" : "-"}${formatMoney(item.amount)}
                    </div>

                    <button class="delete-btn" data-id="${escapeHTML(item.id)}">
                        ${t("delete")}
                    </button>
                </div>
            </div>
        `;
    }).join("");
}

// =====================================
// 17. EXPENSE ANALYSIS
// =====================================

function getCategoryTotals(month) {
    const totals = {};

    monthTransactions(month)
        .filter(item => item.type === "expense")
        .forEach(item => {
            totals[item.category] =
                (totals[item.category] || 0) + Number(item.amount || 0);
        });

    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}

function renderAnalysis() {
    const entries = getCategoryTotals(selectedMonth);
    const total = entries.reduce((sum, item) => sum + item[1], 0);

    if (!entries.length) {
        expenseAnalysis.innerHTML =
            `<p class="empty-message">${t("noExpense")}</p>`;
        return;
    }

    const largest = entries[0];

    expenseAnalysis.innerHTML = `
        <div class="analysis-largest">
            🏆 ${t("largest")}: ${escapeHTML(categoryLabel(largest[0]))}
            — ${formatMoney(largest[1])}
        </div>

        ${entries.map(([category, amount]) => {
            const percent = total ? amount / total * 100 : 0;

            return `
                <div class="analysis-row">
                    <div class="analysis-label">
                        <span>${escapeHTML(categoryLabel(category))}</span>
                        <span>${formatMoney(amount)} (${percent.toFixed(1)}%)</span>
                    </div>

                    <div class="bar-background">
                        <div class="bar-fill" style="width:${percent}%"></div>
                    </div>
                </div>
            `;
        }).join("")}
    `;
}

// =====================================
// 18. MONTH COMPARISON
// =====================================

function renderComparison() {
    const months = [...new Set(
        transactions
            .map(item => String(item.date || "").slice(0, 7))
            .filter(monthKey => /^\d{4}-\d{2}$/.test(monthKey))
    )].sort((a, b) => b.localeCompare(a));

    $("monthComparison").innerHTML = months.length ? months.map(monthKey => {
        const totals = monthTotals(monthKey);
        return `<button type="button" class="comparison-card month-choice ${monthKey === selectedMonth ? "selected" : ""}" data-month="${monthKey}">
            <strong>${monthKey}</strong>
            <span>${t("income")}: ${formatMoney(totals.income)}</span>
            <span>${t("expense")}: ${formatMoney(totals.expense)}</span>
            <small>${t("comparisonOpenMonth")}</small>
        </button>`;
    }).join("") : `<p class="empty-message">${t("noMonthRecords")}</p>`;

    const totals = monthTotals(selectedMonth);
    const records = transactions.filter(item => String(item.date || "").startsWith(selectedMonth));
    $("selectedMonthDetail").innerHTML = `<h3>${selectedMonth} - ${t("comparisonDetails")}</h3>
        <div class="month-detail-totals">
            <p>${t("income")} <strong>${formatMoney(totals.income)}</strong></p>
            <p>${t("expense")} <strong>${formatMoney(totals.expense)}</strong></p>
        </div>
        ${records.length ? `<ul>${records.map(item => `<li><span>${escapeHTML(item.date || "")} &middot; ${escapeHTML(item.description || item.category || "")}</span><strong class="${item.type === "income" ? "income-text" : "expense-text"}">${item.type === "income" ? "+" : "&minus;"}${formatMoney(Number(item.amount) || 0)}</strong></li>`).join("")} </ul>` : `<p class="empty-message">${t("noMonthRecords")}</p>`}
    `;
}

$("monthComparison").addEventListener("click", event => {
    const card = event.target.closest("[data-month]");
    if (!card || card.dataset.month === selectedMonth) return;
    selectedMonth = card.dataset.month;
    renderAll();
});

// =====================================
// 25. MONTHLY REPORT
// =====================================

function renderReportSummary() {
    const current = monthTotals(selectedMonth);
    const previousMonth = previousMonthKey(selectedMonth);
    const previous = monthTotals(previousMonth);

    $("reportSummary").innerHTML = `
        <div class="report-card">
            <small>${t("income")}</small>
            <strong>${formatMoney(current.income)}</strong>
            <span class="report-change">${selectedMonth}</span>
        </div>

        <div class="report-card">
            <small>${t("expense")}</small>
            <strong>${formatMoney(current.expense)}</strong>
            <span class="report-change">
                ${previousMonth}: ${formatMoney(previous.expense)}
            </span>
        </div>

        <div class="report-card">
            <small>${t("balance")}</small>
            <strong>${formatMoney(current.balance)}</strong>
            <span class="report-change">${t("income")} - ${t("expense")}</span>
        </div>

        <div class="report-card">
            <small>${t("previousExpense")}</small>
            <strong>${formatMoney(previous.expense)}</strong>
            <span class="report-change">${previousMonth}</span>
        </div>
    `;
}

function renderSixMonthTrend() {
    const [year, month] = selectedMonth.split("-").map(Number);
    const months = [];

    for (let i = 5; i >= 0; i--) {
        const date = new Date(year, month - 1 - i, 1);

        months.push(
            `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
        );
    }

    const values = months.map(month => ({
        month,
        ...monthTotals(month)
    }));

    const maxValue = Math.max(
        1,
        ...values.flatMap(item => [item.income, item.expense])
    );

    $("reportTrend").innerHTML = `
        <div class="report-trend-grid">
            ${values.map(item => `
                <div class="report-trend-item">
                    <div class="report-trend-bars">
                        <div
                            class="report-trend-bar report-income"
                            title="${t("income")}: ${formatMoney(item.income)}"
                            style="height:${Math.max(2, item.income / maxValue * 100)}%">
                        </div>

                        <div
                            class="report-trend-bar report-expense"
                            title="${t("expense")}: ${formatMoney(item.expense)}"
                            style="height:${Math.max(2, item.expense / maxValue * 100)}%">
                        </div>
                    </div>

                    <div class="report-month-label">
                        ${Number(item.month.slice(5))}${language === "en" ? "" : language === "mn" ? " сар" : "월"}
                    </div>
                </div>
            `).join("")}
        </div>

        <p class="report-empty">
            🟢 ${t("income")}　 🌸 ${t("expense")}
        </p>
    `;
}

function renderMonthlyCategories() {
    const entries = getCategoryTotals(selectedMonth);
    const total = entries.reduce((sum, item) => sum + item[1], 0);

    if (!entries.length) {
        $("reportCategories").innerHTML =
            `<p class="report-empty">${t("noExpense")}</p>`;
        return;
    }

    $("reportCategories").innerHTML = entries.map(([category, amount]) => {
        const percent = total ? amount / total * 100 : 0;

        return `
            <div class="report-bar-row">
                <div class="report-bar-label">
                    <span>${escapeHTML(categoryLabel(category))}</span>
                    <span>${formatMoney(amount)} (${percent.toFixed(1)}%)</span>
                </div>

                <div class="report-bar-track">
                    <div class="report-bar-fill"
                        style="width:${percent}%">
                    </div>
                </div>
            </div>
        `;
    }).join("");
}

function renderReports() {
    renderReportSummary();
    renderSixMonthTrend();
    renderMonthlyCategories();
}

// =====================================
// 26. EXCEL DOWNLOAD
// =====================================

function downloadExcel() {
    const list = monthTransactions(selectedMonth);

    if (!list.length) {
        alert(t("noMonthRecords"));
        return;
    }

    if (!window.XLSX) {
        alert("Excel library could not be loaded.");
        return;
    }

    const data = list.map(item => ({
        Date: item.date,
        Type: item.type === "income" ? t("income") : t("expense"),
        Category: categoryLabel(item.category),
        Description: item.description,
        Amount: Number(item.amount)
    }));

    const worksheet = window.XLSX.utils.json_to_sheet(data);
    const workbook = window.XLSX.utils.book_new();

    window.XLSX.utils.book_append_sheet(
        workbook,
        worksheet,
        "Transactions"
    );

    window.XLSX.writeFile(
        workbook,
        `SB_Budget_${selectedMonth}.xlsx`
    );
}

$("excelDownloadBtn").addEventListener("click", downloadExcel);

// =====================================
// 27. PDF DOWNLOAD
// =====================================

function downloadPDF() {
    const list = monthTransactions(selectedMonth);

    if (!list.length) {
        alert(t("noMonthRecords"));
        return;
    }

    const totals = monthTotals(selectedMonth);
    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        alert(t("popupBlocked"));
        return;
    }

    const rows = list.map(item => `
        <tr>
            <td>${escapeHTML(item.date)}</td>
            <td>${item.type === "income" ? t("income") : t("expense")}</td>
            <td>${escapeHTML(categoryLabel(item.category))}</td>
            <td>${escapeHTML(item.description)}</td>
            <td>${formatMoney(item.amount)}</td>
        </tr>
    `).join("");

    printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="${language}">
        <head>
            <meta charset="UTF-8">
            <title>S&B Smart Budget - ${selectedMonth}</title>

            <style>
                body {
                    font-family: Arial, sans-serif;
                    padding: 30px;
                    color: #493b42;
                }

                h1 {
                    text-align: center;
                    color: #c96385;
                }

                .summary {
                    display: flex;
                    gap: 15px;
                    margin: 30px 0;
                }

                .summary div {
                    border: 1px solid #f3dce5;
                    padding: 15px;
                    border-radius: 10px;
                    flex: 1;
                    text-align: center;
                }

                table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-top: 25px;
                }

                th, td {
                    border: 1px solid #ddd;
                    padding: 10px;
                    text-align: center;
                }

                th {
                    background: #fff0f5;
                }
            </style>
        </head>

        <body>
            <h1>🌷 S&B – Smart Budget</h1>
            <h2>${selectedMonth}</h2>

            <div class="summary">
                <div>
                    <p>${t("income")}</p>
                    <strong>${formatMoney(totals.income)}</strong>
                </div>

                <div>
                    <p>${t("expense")}</p>
                    <strong>${formatMoney(totals.expense)}</strong>
                </div>

                <div>
                    <p>${t("balance")}</p>
                    <strong>${formatMoney(totals.balance)}</strong>
                </div>
            </div>

            <h3>${t("historyTitle")}</h3>

            <table>
                <thead>
                    <tr>
                        <th>${t("date")}</th>
                        <th>${t("type") || "Type"}</th>
                        <th>${t("category")}</th>
                        <th>${t("description")}</th>
                        <th>${t("amount")}</th>
                    </tr>
                </thead>

                <tbody>${rows}</tbody>
            </table>

            <script>
                window.onload = function() {
                    window.print();
                };
            <\/script>
        </body>
        </html>
    `);

    printWindow.document.close();
}

$("pdfDownloadBtn").addEventListener("click", downloadPDF);

// =====================================
// 28. RENDER ALL
// =====================================

function renderAll() {
    if (monthPicker) {
        monthPicker.value = selectedMonth;
    }

    updateSummary();
    renderTransactions();
    renderAnalysis();
    renderComparison();
    renderReports();
    renderSavingsPlans();
    renderAchievements();
    renderCalendar();
}

// =====================================
// 29. INITIALIZE
// =====================================

setTransactionType("income");

dateInput.value = today;
monthPicker.value = selectedMonth;
$("savingsStartDate").value = today;
$("calendarEntryDate").value = selectedCalendarDate;
updateCalendarAmountField();

applyLanguage();
renderAll();
if (firebaseConfigured) {
    startFirebaseSession();
} else {
    authSubmit.disabled = true;
    authMessage.textContent = t("firebaseSetupNeeded");
    restoreLocalSession();
}
checkCalendarReminders();
setInterval(checkCalendarReminders, 30000);
