let passingTest = null;
let studentAnswers = {};
let currentPassingIndex = 0;
let remainingTime = 0;
let testTimer = null;
let attemptId = null;
let autoSaveTimer = null;

document.addEventListener("DOMContentLoaded", async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const testId = parseInt(urlParams.get("id"));

    if (!testId) {
        alert("Не выбран тест");
        window.location.href = `${apiUrl}/student/tests.html`;
        return;
    }

    const who = await fetch(`${apiUrl}/api/whoami`).then(r => r.json());
    if (!who.logged_in || who.role !== "student") {
        window.location.href = `${apiUrl}/`;
        return;
    }

    window.currentUser = who;

    await startTest(testId);
});


async function startTest(testId) {
    const res = await fetch(`${apiUrl}/student/get_test/${testId}`);
    const data = await res.json();

    if (data.error) {
        alert(data.error);
        window.location.href = `${apiUrl}/student/tests.html`;
        return;
    }

    passingTest = data.test;
    attemptId = data.attempt.attempt_id;
    remainingTime = data.attempt.time_remaining;
    studentAnswers = data.saved_answers || {};

    currentPassingIndex = 0;

    startTestTimer();
    startAutoSave();
    renderPassingQuestion();
}


function startTestTimer() {
    updateTimerDisplay();

    testTimer = setInterval(() => {
        remainingTime--;

        if (remainingTime <= 0) {
            clearInterval(testTimer);
            clearInterval(autoSaveTimer);
            alert("Время вышло! Тест будет автоматически отправлен.");
            submitTest();
        }

        updateTimerDisplay();
    }, 1000);
}

function updateTimerDisplay() {
    const timerDiv = document.getElementById("testTimer");
    if (!timerDiv) return;

    const minutes = Math.floor(remainingTime / 60);
    const seconds = remainingTime % 60;

    timerDiv.innerText =
        `Оставшееся время: ${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}


function startAutoSave() {
    autoSaveTimer = setInterval(saveProgress, 5000);
}

async function saveProgress() {
    if (!attemptId) return;

    try {
        await fetch(`${apiUrl}/student/save_progress`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                attempt_id: attemptId,
                time_remaining: remainingTime,
                answers: studentAnswers
            })
        });
    } catch (e) {
        console.warn("Ошибка автосохранения:", e.message);
    }
}


function renderPassingQuestion() {
    const q = passingTest.questions[currentPassingIndex];

    document.getElementById("testTitle").innerText = passingTest.name;
    document.getElementById("questionNumber").innerText =
        `Вопрос ${currentPassingIndex + 1} из ${passingTest.questions.length}`;
    document.getElementById("questionTextPass").innerText = q.description;

    let html = "";
    const selected = q.type === "text"
        ? studentAnswers[q.id] || ""
        : studentAnswers[q.id] || [];

    if (q.type === "single") {
        q.options.forEach(opt => {
            const checked = selected.includes(opt.id) ? "checked" : "";
            html += `
                <label class="answer-option">
                    <input type="radio" name="answer-${q.id}" value="${opt.id}" ${checked}>
                    <span>${opt.description}</span>
                </label>
            `;
        });
    }
    else if (q.type === "multiple") {
        q.options.forEach(opt => {
            const checked = selected.includes(opt.id) ? "checked" : "";
            html += `
                <label class="answer-option">
                    <input type="checkbox" name="answer-${q.id}" value="${opt.id}" ${checked}>
                    <span>${opt.description}</span>
                </label>
            `;
        });
    }
    else if (q.type === "text") {
        html += `
            <input
                type="text"
                class="student-text-input"
                id="text-answer-${q.id}"
                value="${selected}"
                placeholder="Введите ответ..."
                style="width:100%; padding:10px; font-size:16px;"
            >
        `;
    }

    document.getElementById("answersContainer").innerHTML = html;

    const btnPrev = document.getElementById("btnPrevQuestion");
    btnPrev.disabled = currentPassingIndex === 0;

    const btnNext = document.getElementById("btnNextQuestion");
    btnNext.innerText =
        currentPassingIndex === passingTest.questions.length - 1
            ? "Завершить тест"
            : "Следующий";
}

function nextPassingQuestion() {
    saveSelectedOption();

    if (currentPassingIndex === passingTest.questions.length - 1) {
        if (confirm("Завершить тест?")) {
            submitTest();
        }
        return;
    }

    currentPassingIndex++;
    renderPassingQuestion();
}

function prevPassingQuestion() {
    saveSelectedOption();

    if (currentPassingIndex > 0) {
        currentPassingIndex--;
        renderPassingQuestion();
    }
}


function saveSelectedOption() {
    const q = passingTest.questions[currentPassingIndex];

    if (q.type === "single") {
        const selected = document.querySelector(`input[name="answer-${q.id}"]:checked`);
        studentAnswers[q.id] = selected ? [Number(selected.value)] : [];
    }
    else if (q.type === "multiple") {
        const selected = document.querySelectorAll(`input[name="answer-${q.id}"]:checked`);
        studentAnswers[q.id] = Array.from(selected).map(el => Number(el.value));
    }
    else if (q.type === "text") {
        const input = document.getElementById(`text-answer-${q.id}`);
        studentAnswers[q.id] = input ? input.value.trim() : "";
    }
}


async function submitTest() {
    if (testTimer) clearInterval(testTimer);
    if (autoSaveTimer) clearInterval(autoSaveTimer);
    saveSelectedOption();

    try {
        const res = await fetch(`${apiUrl}/student/submit_answers`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                attempt_id: attemptId,
                answers: Object.entries(studentAnswers).map(([qid, val]) => {
                    const question = passingTest.questions.find(q => q.id == qid);
                    if (question.type === "text") {
                        return { question_id: Number(qid), text_answer: val };
                    } else {
                        return { question_id: Number(qid), selected_options: val };
                    }
                }),
                time_spent: passingTest.time_limit * 60 - remainingTime
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка отправки теста");

        alert(`Тест завершён! Ваш результат: ${data.score} баллов`);

        passingTest = null;
        studentAnswers = {};
        attemptId = null;

        document.getElementById("testPassingWindow").classList.add("hidden");
        backToStudentDashboard();

    } catch (err) {
        console.error("submitTest -> ошибка:", err);
        alert("Ошибка: " + err.message);
    }
}


function backToStudentDashboard() {
    window.location.href = `${apiUrl}/student/tests`;
}
