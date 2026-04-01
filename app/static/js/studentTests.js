let assignedTests = [];

document.addEventListener("DOMContentLoaded", () => {
    showStudentTests();
});

async function showStudentTests() {
    document.getElementById("studentTestsWindow").classList.remove("hidden");

    try {
        const res = await fetch(`${apiUrl}/api/student/tests`);
        const data = await res.json();

        if (data.error) {
            alert(data.error);
            window.location.href = `${apiUrl}/`;
            return;
        }

        assignedTests = data;
        renderAssignedTests();

    } catch (err) {
        console.error(err);
    }
}

async function renderAssignedTests() {
    const container = document.getElementById("assignedTestsList");
    container.innerHTML = "";

    for (const test of assignedTests) {
        const remainingRes = await fetch(`${apiUrl}/student/get_remaining_attempts?test_id=${test.id}`);
        const remaining = (await remainingRes.json()).remaining;

        const card = document.createElement("div");
        card.className = "test-card";

        card.innerHTML = `
            <b>${test.name}</b><br>
            Вопросов: <b>${test.questions_count}</b><br>
            Время: <b>${test.time_limit} мин</b><br>
            Всего попыток: <b>${test.attempts}</b><br>
            Осталось: <b>${remaining}</b><br>
            Макс. балл: <b>${test.max_score}</b><br><br>
            <button id="startBtn_${test.id}" style="margin-bottom: 20px;">Начать тест</button>
        `;

        container.appendChild(card);

        const btn = card.querySelector("button");
        if (remaining > 0) {
            btn.onclick = () => {
                window.location.href = `${apiUrl}/student/passTest.html?id=${test.id}`;
            };
        } else {
            btn.disabled = true;
            btn.style.background = "#777";
            btn.style.cursor = "not-allowed";
        }
    }
}

function backToStudentDashboard() {
    window.location.href = `${apiUrl}/student/dashboard`;
}
