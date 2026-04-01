let testData = null;

document.addEventListener("DOMContentLoaded", async () => {
    const path = window.location.pathname;
    const testId = path.split("/").pop();

    const who = await fetch(`${apiUrl}/api/whoami`);
    const user = await who.json();
    if (!user.logged_in || user.role !== "teacher") window.location.href = `${apiUrl}/`;

    await loadTest(testId);

    document.getElementById("saveTestBtn").onclick = saveTest;
    document.getElementById("addQuestionBtn").onclick = () => openQuestionEditor();

    document.getElementById("qEditorType").addEventListener("change", () => {
    const type = document.getElementById("qEditorType").value;
    const inputs = document.querySelectorAll(".ans-correct");

        inputs.forEach(input => {
            const newInput = document.createElement("input");
            newInput.type = type === "single" ? "radio" : "checkbox";
            newInput.className = "ans-correct";
            newInput.name = "correct-group";
            newInput.checked = input.checked;

            input.replaceWith(newInput);
        });
        if (type === "text") {
            renderTextAnswerEditor();
        }
    });
});


async function loadTest() {
    const urlParams = new URLSearchParams(window.location.search);
    const id = urlParams.get("id");
    const res = await fetch(`${apiUrl}/api/teacher/get_test/${id}`);
    testData = await res.json();

    if (testData.error) return alert(testData.error);

    document.getElementById("testTitle").textContent = testData.name;

    document.getElementById("editTestName").value = testData.name;
    document.getElementById("editMaxScore").value = testData.max_score;
    document.getElementById("editTimeLimit").value = testData.time_limit;
    document.getElementById("editAttempts").value = testData.attempts;

    renderQuestions();
}


function renderQuestions() {
    const container = document.getElementById("questionsContainer");
    container.innerHTML = "";

    testData.questions.forEach((q, index) => {
        const block = document.createElement("div");
        block.className = "question-row";

        block.innerHTML = `
            <div class="q-index">${index + 1}.</div>
            <div class="q-text">
                <b>${q.description}</b> (сложность: ${q.weight})
            </div>
            <div class="q-actions">
                <button onclick="openQuestionEditor(${q.id})">Изменить</button>
            </div>
            <div class="q-actions">
                <button class="danger" onclick="deleteQuestion(${q.id})">Удалить</button>
            </div>
        `;

        container.appendChild(block);
    });
}


function openQuestionEditor(qId = null) {
    const editor = document.getElementById("questionEditor");
    editor.classList.remove("hidden");

    let q = testData.questions.find(x => x.id === qId) || {
        id: null,
        description: "",
        weight: 1,
        type: "single",
        options: []
    };

    document.getElementById("qEditorId").value = q.id ?? "";
    document.getElementById("qEditorDesc").value = q.description;
    document.getElementById("qEditorWeight").value = q.weight;
    document.getElementById("qEditorType").value = q.type;

    renderAnswerOptions(q);
}

function renderAnswerOptions(q) {
    const cont = document.getElementById("answerOptionsContainer");
    cont.innerHTML = "";

    if (q.type === "text") {
        renderTextAnswerEditor(q.options);
        return;
    }
    const isSingle = q.type === "single";

    q.options.forEach((o, index) => {
        const row = document.createElement("div");
        row.className = "editor-answer-row";
        row.dataset.optionId = o.id;

        row.innerHTML = `
            <div>${index + 1}.</div>

            <input
                type="${isSingle ? "radio" : "checkbox"}"
                class="ans-correct"
                name="correct-group"
                ${o.is_correct ? "checked" : ""}
            >

            <input type="text" class="ans-desc" value="${o.description}">

            <button class="danger" onclick="softDeleteAnswer(this)">✕</button>
        `;

        cont.appendChild(row);
    });
}


async function saveQuestion() {
    const id = document.getElementById("qEditorId").value;
    const desc = document.getElementById("qEditorDesc").value.trim();
    const weight = parseInt(document.getElementById("qEditorWeight").value);
    const type = document.getElementById("qEditorType").value;

    if (isNaN(weight) || weight <= 0) {
        return alert("Сложность должна быть положительным числом (от 0)");
    }

    if (!desc) return alert("Введите текст вопроса");

    const rows = [...document.querySelectorAll(".editor-answer-row")];

    const filledOptions = rows.filter(row =>
        row.dataset.deleted !== "true" &&
        row.querySelector(".ans-desc").value.trim() !== ""
    );

    if (type === "text") {
        if (filledOptions.length === 0) {
            return alert("Введите хотя бы один правильный текстовый ответ");
        }
    } else {
        if (filledOptions.length === 0) {
            return alert("Добавьте хотя бы один вариант ответа");
        }

        const hasCorrect = filledOptions.some(row =>
            row.querySelector(".ans-correct").checked
        );

        if (!hasCorrect) {
            return alert("Отметьте хотя бы один правильный вариант");
        }
    }

    let q;

    if (id) {
        q = testData.questions.find(x => x.id == id);

        const res = await fetch(`${apiUrl}/api/teacher/update_question/${id}`, {
            method: "PUT",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({ description: desc, type, weight })
        });

        const r = await res.json();
        if (r.error) return alert(r.error);

        q.description = desc;
        q.type = type;
        q.weight = weight;
    }
    else {
        const res = await fetch(`${apiUrl}/api/teacher/add_question`, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                test_id: testData.id,
                description: desc,
                type,
                weight
            })
        });

        const r = await res.json();
        if (r.error) return alert(r.error);

        q = { id: r.question_id, description: desc, type, weight, options: [] };
        testData.questions.push(q);
    }

    for (let row of filledOptions) {
        const desc = row.querySelector(".ans-desc").value.trim();
        const isCorrect = row.querySelector(".ans-correct").checked;

        if (!row.dataset.optionId) {
            const res = await fetch(`${apiUrl}/api/teacher/add_answer_option`, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({ question_id: q.id, description: desc, is_correct: isCorrect })
            });
            const r = await res.json();
            q.options.push({ id: r.option_id, description: desc, is_correct: isCorrect });
        } else {
            const optionId = row.dataset.optionId;
            const res = await fetch(`${apiUrl}/api/teacher/update_answer_option/${optionId}`, {
                method: "PUT",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({ description: desc, is_correct: isCorrect })
            });
            const r = await res.json();
            if (r.error) return alert(r.error);
        }
    }

    const deletedRows = rows.filter(row => row.dataset.deleted === "true" && row.dataset.optionId);
    for (let row of deletedRows) {
        const optionId = row.dataset.optionId;
        await fetch(`${apiUrl}/api/teacher/delete_answer_option/${optionId}`, { method: "DELETE" });

        q.options = q.options.filter(o => o.id !== parseInt(optionId));
    }

    closeQuestionEditor();
    renderQuestions();
}

function closeQuestionEditor() {
    document.getElementById("questionEditor").classList.add("hidden");
}


async function deleteQuestion(qId) {
    if (!confirm("Удалить вопрос?")) return;

    await fetch(`${apiUrl}/api/teacher/delete_question/${qId}`, { method: "DELETE" });

    testData.questions = testData.questions.filter(q => q.id !== qId);

    renderQuestions();
}


async function deleteAnswerOption(qId, optionId) {
    if (!confirm("Удалить вариант?")) return;

    await fetch(`${apiUrl}/api/teacher/delete_answer_option/${optionId}`, { method: "DELETE" });

    const q = testData.questions.find(x => x.id === qId);
    q.options = q.options.filter(o => o.id !== optionId);

    openQuestionEditor(qId);
}


async function saveTest() {
    const name = document.getElementById("editTestName").value.trim();
    const max_score = parseInt(document.getElementById("editMaxScore").value);
    const time_limit = parseInt(document.getElementById("editTimeLimit").value);
    const attempts = parseInt(document.getElementById("editAttempts").value);

    if (!name) {
        return alert("Введите название теста!");
    }

    if (isNaN(max_score) || max_score <= 0) {
        return alert("Максимальный балл должен быть положительным числом (от 0)!");
    }

    if (isNaN(time_limit) || time_limit <= 0) {
        return alert("Временной лимит должен быть положительным числом (от 0)!");
    }

    if (isNaN(attempts) || attempts <= 0) {
        return alert("Количество попыток должно быть положительным числом (от 0)!");
    }

    const res = await fetch(`${apiUrl}/api/teacher/update_test/${testData.id}`, {
        method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            name, max_score, time_limit, attempts
        })
    });

    /*const payload = {
        name: document.getElementById("editTestName").value.trim(),
        max_score: parseInt(document.getElementById("editMaxScore").value),
        time_limit: parseInt(document.getElementById("editTimeLimit").value),
        attempts: parseInt(document.getElementById("editAttempts").value)
    };

    if (!name) {
        return alert("Введите название теста!");
    }

    if (isNaN(max_score) || max_score <= 0) {
        return alert("Максимальный балл должен быть положительным числом (от 0)!");
    }

    if (isNaN(time_limit) || time_limit <= 0) {
        return alert("Временной лимит должен быть положительным числом (от 0)!");
    }

    if (isNaN(attempts) || attempts <= 0) {
        return alert("Количество попыток должно быть положительным числом (от 0)!");
    }

    const res = await fetch(`${apiUrl}/api/teacher/update_test/${testData.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });*/

    const data = await res.json();
    if (data.error) return alert(data.error);

    alert("Изменения сохранены!");
}

function addAnswerField() {
    const cont = document.getElementById("answerOptionsContainer");
    const type = document.getElementById("qEditorType").value;
    const index = cont.children.length + 1;

    const row = document.createElement("div");
    row.className = "editor-answer-row";

    if (type === "text") {
        row.innerHTML = `
            <div>${index}.</div>

            <input type="hidden" class="ans-correct" checked>

            <input type="text" class="ans-desc" placeholder="Правильный ответ">

            <button class="danger" onclick="softDeleteAnswer(this)">✕</button>
        `;
    } else {
        row.innerHTML = `
            <div>${index}.</div>

            <input
                type="${type === "single" ? "radio" : "checkbox"}"
                class="ans-correct"
                name="correct-group"
            >

            <input type="text" class="ans-desc" placeholder="Текст ответа">

            <button class="danger" onclick="softDeleteAnswer(this)">✕</button>
        `;
    }

    cont.appendChild(row);
}

function softDeleteAnswer(button) {
    const row = button.parentNode;
    row.dataset.deleted = "true";
    row.style.display = "none";
}

function renderTextAnswerEditor(existingOptions = []) {
    const cont = document.getElementById("answerOptionsContainer");
    cont.innerHTML = "";

    const answers = existingOptions.length
        ? existingOptions
        : [{ id: null, description: "", is_correct: true }];

    answers.forEach((o, index) => {
        const row = document.createElement("div");
        row.className = "editor-answer-row";
        if (o.id) row.dataset.optionId = o.id;

        row.innerHTML = `
            <div>${index + 1}.</div>

            <input type="hidden" class="ans-correct" checked>

            <input
                type="text"
                class="ans-desc"
                value="${o.description ?? ""}"
                placeholder="Правильный ответ"
            >

            <button class="danger" onclick="softDeleteAnswer(this)">✕</button>
        `;

        cont.appendChild(row);
    });
}

