let teacherTests = [];
let assignedGroups = [];
let currentTestId = null;
let currentGroupId = null;
let currentStudentId = null;

document.addEventListener("DOMContentLoaded", () => {
    initPage();
});

async function initPage() {
    try {
        await loadTests();
        hookModalCloseHandlers();
    } catch (err) {
        console.error("Init error:", err);
    }
}

async function loadTests() {
    const res = await fetch(`${apiUrl}/api/teacher/tests`);
    if (!res.ok) throw new Error("Не удалось загрузить тесты");
    teacherTests = await res.json();

    const select = document.getElementById("resultsTestSelect");
    select.innerHTML = "";

    if (!Array.isArray(teacherTests) || teacherTests.length === 0) {
        select.innerHTML = `<option value="">Тестов нет</option>`;
        return;
    }

    teacherTests.forEach(t => {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.name;
        select.appendChild(opt);
    });

    select.addEventListener("change", async () => {
        await loadGroups();
    });

    await loadGroups();
}

async function loadGroups() {
    const selectTest = document.getElementById("resultsTestSelect");
    currentTestId = selectTest.value;
    const selectGroup = document.getElementById("resultsGroupSelect");
    selectGroup.innerHTML = "";

    if (!currentTestId) {
        selectGroup.innerHTML = `<option value="">Выберите тест</option>`;
        return;
    }

    const res = await fetch(`${apiUrl}/api/teacher/get_assigned_groups/${currentTestId}`);
    if (!res.ok) {
        console.error("Ошибка загрузки назначенных групп");
        selectGroup.innerHTML = `<option value="">Ошибка загрузки групп</option>`;
        return;
    }

    assignedGroups = await res.json();

    if (!Array.isArray(assignedGroups) || assignedGroups.length === 0) {
        selectGroup.innerHTML = `<option value="">Нет назначенных групп</option>`;
        return;
    }

    assignedGroups.forEach(g => {
        const opt = document.createElement("option");
        opt.value = g.group_id;
        opt.textContent = g.group_name;
        selectGroup.appendChild(opt);
    });
}

async function loadBestResults() {
    const testSelect = document.getElementById("resultsTestSelect");
    const groupSelect = document.getElementById("resultsGroupSelect");

    const testId = testSelect.value;
    const groupId = groupSelect.value;

    const box = document.getElementById("resultsList");
    box.innerHTML = "";

    if (!testId || !groupId) {
        box.innerHTML = "<p>Выберите тест и группу</p>";
        return;
    }

    currentTestId = testId;
    currentGroupId = groupId;

    const res = await fetch(`${apiUrl}/api/teacher/get_best_results/${encodeURIComponent(testId)}/${encodeURIComponent(groupId)}`);
    if (!res.ok) {
        box.innerHTML = "<p>Ошибка при загрузке результатов</p>";
        return;
    }

    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
        box.innerHTML = "<p>Нет данных</p>";
        return;
    }

    for (const st of list) {
        const card = document.createElement("div");
        card.className = "result-card";
        const info = document.createElement("div");
        info.innerHTML = `<b>${escapeHtml(st.name)}</b><br><b>${st.score}</b> баллов; лучшая попытка: <b>${st.attempt}</b></br>`;

        const btn = document.createElement("button");
        btn.className = "btn-primary";
        btn.textContent = "Посмотреть";
        btn.style = "margin-bottom: 20px";
        btn.addEventListener("click", () => openStudentAttempts(st.student_id, st.name));

        card.appendChild(info);
        card.appendChild(btn);
        box.appendChild(card);
    }
}

async function openStudentAttempts(studentId, studentName) {
    if (!currentTestId) {
        alert("Сначала выберите тест и группу");
        return;
    }

    currentStudentId = studentId;

    const res = await fetch(`${apiUrl}/api/teacher/get_student_attempts/${encodeURIComponent(studentId)}/${encodeURIComponent(currentTestId)}`);
    if (!res.ok) {
        return alert("Не удалось получить попытки студента");
    }
    const attempts = await res.json();

    const select = document.getElementById("attemptSelect");
    select.innerHTML = "";

    if (!Array.isArray(attempts) || attempts.length === 0) {
        select.innerHTML = `<option value="">Попыток нет</option>`;
        document.getElementById("attemptDetails").innerHTML = "<p>Попыток нет</p>";
        document.getElementById("attemptStudentName").textContent = `Ответы студента: ${studentName}`;
        showAttemptModal();
        return;
    }

    attempts.forEach(a => {
        const opt = document.createElement("option");
        opt.value = a.result_id;

        const time = a.time_spent ? `${a.time_spent} сек.` : "время неизвестно";

        opt.textContent = `Попытка ${a.attempt} — ${a.score} баллов — ${time}`;
        select.appendChild(opt);
    });

    select.onchange = () => {
        const val = select.value;
        if (val) loadAttemptDetails(val);
    };

    const firstTime = attempts[0].time_spent
        ? `${attempts[0].time_spent} сек.`
        : "время неизвестно"
    document.getElementById("attemptStudentName").textContent =
        `Ответы студента: ${studentName}`;

    const firstId = attempts[0].result_id;
    await loadAttemptDetails(firstId);

    showAttemptModal();
}


async function loadAttemptDetails(resultId) {
    if (!resultId) {
        document.getElementById("attemptDetails").innerHTML = "<p>Попытка не указана</p>";
        return;
    }

    const res = await fetch(`${apiUrl}/api/teacher/get_attempt_details/${encodeURIComponent(resultId)}`);
    if (!res.ok) {
        document.getElementById("attemptDetails").innerHTML = "<p>Ошибка при загрузке деталей</p>";
        return;
    }

    const data = await res.json();
    if (data.error) {
        document.getElementById("attemptDetails").innerHTML = `<p>${escapeHtml(data.error)}</p>`;
        return;
    }

    const box = document.getElementById("attemptDetails");
    box.innerHTML = "";

    if (!Array.isArray(data.questions) || data.questions.length === 0) {
        box.innerHTML = "<p>Вопросов нет</p>";
        return;
    }

    data.questions.forEach((q, idx) => {
        const wrapper = document.createElement("div");
        wrapper.className = "question-block";

        const title = document.createElement("h3");
        title.textContent = `Вопрос ${idx + 1}: ${q.description}`;
        wrapper.appendChild(title);

        const meta = document.createElement("div");
        meta.innerHTML = `<small>Сложность: ${q.points} • Тип: ${escapeHtml(q.type)}</small>`;
        wrapper.appendChild(meta);

        if (q.type === "text") {
            const textBox = document.createElement("div");
            textBox.className = "text-answer-box";
            let statusText = q.is_correct ? "(правильный)" : "(неправильный)";
            textBox.innerHTML = `
                <p><b>Ответ студента:</b></p>
                <div class="student-text-answer">
                    ${q.text_answer ? escapeHtml(q.text_answer) : "<i>Нет ответа</i>"}${statusText}
                </div>
            `;

            wrapper.appendChild(textBox);

        }
        else {
            const ul = document.createElement("ul");

            q.options.forEach(opt => {
                const li = document.createElement("li");

                let color = "";
                if (opt.is_correct) color = "green";
                if (q.selected && q.selected.includes(opt.id) && !opt.is_correct) color = "red";

                li.style.color = color;
                li.innerHTML = `
                    ${q.selected && q.selected.includes(opt.id) ? "✔️ " : ""}
                    ${escapeHtml(opt.description)}
                    ${opt.is_correct ? " (правильный)" : ""}
                `;

                ul.appendChild(li);
            });

            wrapper.appendChild(ul);
        }

        box.appendChild(wrapper);
        box.appendChild(document.createElement("hr"));
    });

    const attemptSelect = document.getElementById("attemptSelect");
    if (attemptSelect) {
        attemptSelect.value = resultId;
    }
}


function showAttemptModal() {
    const overlay = document.getElementById("attemptModal");
    overlay.style.display = "flex";
    document.body.style.overflow = "hidden";
}
function closeAttemptModal() {
    const overlay = document.getElementById("attemptModal");
    overlay.style.display = "none";
    document.body.style.overflow = "";
}

function hookModalCloseHandlers() {
    const overlay = document.getElementById("attemptModal");
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeAttemptModal();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeAttemptModal();
    });

}

function goBack() {
    window.location.href = `${apiUrl}/teacher/dashboard`;
}

function escapeHtml(unsafe) {
    if (unsafe === null || unsafe === undefined) return "";
    return String(unsafe)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
