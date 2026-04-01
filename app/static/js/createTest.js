let editingTest = null;
let currentQuestionIndex = 0;
document.addEventListener("DOMContentLoaded", async () => {
    try {
        const res = await fetch(`${apiUrl}/api/whoami`);
        const data = await res.json();
        if (!data.logged_in || data.role !== "teacher") {
            window.location.href = `${apiUrl}/`;
            return;
        }
        window.currentUser = data;
    } catch (err) {
        console.error(err);
        window.location.href = `${apiUrl}/`;
    }
});

async function createTest() {
    const name = document.getElementById("newTestName").value.trim();
    const max_score = parseInt(document.getElementById("newMaxScore").value);
    const time_limit = parseInt(document.getElementById("newTimeLimit").value);
    const attempts = parseInt(document.getElementById("newAttempts").value);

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

    const res = await fetch(`${apiUrl}/api/teacher/create_test`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            teacher_id: window.currentUser.teacher_id,
            name, max_score, time_limit, attempts
        })
    });

    const data = await res.json();
    if (data.error) {
        return alert("Ошибка: " + data.error);
    }

    alert("Тест создан! ID: " + data.test_id);
    window.location.href = `${apiUrl}/teacher/edit_test.html?id=${data.test_id}`;
}


function backToTeacherDashboard(){
    window.location.href=`${apiUrl}/teacher/tests`
}
