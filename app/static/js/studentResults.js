let studentTests = [];
let currentTestId = null;

document.addEventListener("DOMContentLoaded", async () => {
    await checkSessionAndLoad();
    hookModalCloseHandlers();
});

async function checkSessionAndLoad() {
    try {
        const whoRes = await fetch(`${apiUrl}/api/whoami`);
        const who = await whoRes.json();

        if (!who.logged_in || who.role !== "student") {
            alert("Вам необходимо войти как студент");
            window.location.href = `${apiUrl}/`;
            return;
        }

        window.currentUser = who;
        await loadStudentTests();

    } catch (err) {
        console.error("Ошибка проверки сессии:", err);
        alert("Ошибка проверки сессии. Попробуйте войти снова.");
        window.location.href = `${apiUrl}/`;
    }
}

async function loadStudentTests() {
    try {
        const res = await fetch(`${apiUrl}/api/student/results/tests`);
        if (res.status === 401) {
            alert("Сессия недействительна. Войдите заново.");
            window.location.href = `${apiUrl}/`;
            return;
        }

        const list = await res.json();

        const select = document.getElementById("studentResultsTestSelect");
        select.innerHTML = "";

        if (!Array.isArray(list) || list.length === 0) {
            select.innerHTML = `<option value="">Нет результатов</option>`;
            return;
        }

        studentTests = list;

        list.forEach(t => {
            const opt = document.createElement("option");
            opt.value = t.id;
            opt.textContent = t.name;
            select.appendChild(opt);
        });

    } catch (err) {
        console.error("Ошибка загрузки тестов:", err);
        alert("Не удалось загрузить тесты");
    }
}

async function loadStudentAttempts() {
    if (!currentUser) {
        alert("Сессия недействительна. Войдите снова.");
        window.location.href = `${apiUrl}/`;
        return;
    }

    const testId = document.getElementById("studentResultsTestSelect").value;
    if (!testId) return alert("Выберите тест");

    currentTestId = testId;

    try {
        const res = await fetch(`${apiUrl}/api/student/results/get_attempts/${encodeURIComponent(testId)}`);
        if (res.status === 401) {
            alert("Сессия недействительна. Войдите снова.");
            window.location.href = `${apiUrl}/`;
            return;
        }

        const attempts = await res.json();
        renderAttempts(attempts);

    } catch (err) {
        console.error("Ошибка загрузки попыток:", err);
        alert("Не удалось загрузить попытки");
    }
}

function renderAttempts(attempts) {
    const box = document.getElementById("studentResultsList");
    box.innerHTML = "";

    if (!Array.isArray(attempts) || attempts.length === 0) {
        box.innerHTML = "<p>У вас нет попыток по этому тесту</p>";
        return;
    }

    attempts.forEach(a => {
        const div = document.createElement("div");
        div.className = "result-card";

        div.innerHTML = `
            <b>Попытка ${a.attempt}</b>
            <br><b>${a.score}</b> баллов;
            <b>${a.time_spent}</b> сек
        `;

        const btn = document.createElement("button");
        btn.className = "btn-primary";
        btn.textContent = "Посмотреть";
        btn.style = "margin-bottom: 20px";
        btn.onclick = () => openAttemptModal(a.result_id);

        div.appendChild(btn);
        box.appendChild(div);
    });
}

function hookModalCloseHandlers() {
    const modal = document.getElementById("attemptModal");
    modal.addEventListener("click", e => {
        if (e.target === modal) closeAttemptModal();
    });
}

async function openAttemptModal(resultId) {
    console.log("Открываем попытку:", resultId);

    await loadAttemptDetails(resultId);

    const modal = document.getElementById("attemptModal");
    document.body.style.overflow = "hidden";
    modal.style.display = "flex";
}

async function loadAttemptDetails(resultId) {
    const res = await fetch(`${apiUrl}/api/student/get_attempt_details/${encodeURIComponent(resultId)}`);
    if (!res.ok) {
        return alert("Ошибка загрузки попытки");
    }

    const data = await res.json();
    const box = document.getElementById("attemptDetails");
    box.innerHTML = "";

    document.getElementById("attemptTitle").textContent = `Попытка #${data.attempt} — ${data.score} баллов`;

    if (!data.questions?.length) {
        box.innerHTML = "<p>Нет данных по ответам</p>";
        return;
    }

    data.questions.forEach((q, idx) => {
        const wrap = document.createElement("div");
        wrap.className = "question-block";

        wrap.innerHTML = `
            <h3>Вопрос ${idx+1}: ${q.description}</h3>
            <small>Сложность: ${q.points} • Тип: ${q.type}</small>
        `;

        if (q.type === "text") {
            const textBox = document.createElement("div");
            textBox.className = "text-answer-box";
            const statusText = q.is_correct ? "(правильный)" : "(неправильный)";
            textBox.innerHTML = `
                <p><b>Ваш ответ:</b></p>
                <div class="student-text-answer">
                    ${q.text_answer ? q.text_answer : "<i>Нет ответа</i>"}${statusText}
                </div>
            `;

            wrap.appendChild(textBox);

        } else {
            const ul = document.createElement("ul");

            q.options.forEach(opt => {
                const li = document.createElement("li");

                if (opt.is_correct) li.style.color = "green";
                if (q.selected?.includes(opt.id) && !opt.is_correct) li.style.color = "red";

                li.innerHTML = `
                    ${q.selected?.includes(opt.id) ? "✔" : ""}
                    ${opt.description}
                    ${opt.is_correct ? "(верный)" : ""}
                `;

                ul.appendChild(li);
            });

            wrap.appendChild(ul);
        }

        box.appendChild(wrap);
        box.appendChild(document.createElement("hr"));
    });
}

function closeAttemptModal() {
    const modal = document.getElementById("attemptModal");
    modal.style.display = "none";
    document.body.style.overflow = "";
}

function hookModalCloseHandlers() {
    const overlay = document.getElementById("attemptModal");

    overlay.addEventListener("click", e => {
        if (e.target === overlay) closeAttemptModal();
    });

    document.addEventListener("keydown", e => {
        if (e.key === "Escape") closeAttemptModal();
    });
}

function goBack() {
    window.location.href = `${apiUrl}/student/dashboard`;
}

