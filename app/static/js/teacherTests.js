let teacherTestsCache = [];

async function showTeacherTests() {
    document.getElementById("teacherTestsDiv").classList.remove("hidden");
    try {
        const res = await fetch(`${apiUrl}/api/teacher/tests`);
        const data = await res.json();

        if (data.error) {
            alert(data.error);
            window.location.href = `${apiUrl}/`;
            return;
        }

        teacherTestsCache = data;

        const dropdown = document.getElementById("testsDropdown");
        dropdown.innerHTML = "";

        if (!teacherTestsCache.length) {
            const opt = document.createElement("option");
            opt.textContent = "Тестов нет";
            dropdown.appendChild(opt);
            return;
        }

        teacherTestsCache.forEach(t => {
            const option = document.createElement("option");
            option.value = t.id;
            option.textContent = t.name;
            dropdown.appendChild(option);
        });

        updateTestInfo();

    } catch (err) {
        console.error(err);
    }
}

function updateTestInfo() {
    const id = document.getElementById("testsDropdown").value;
    const box = document.getElementById("testInfoBox");

    const test = teacherTestsCache.find(t => t.id == id);

    if (!test) {
        box.classList.add("hidden");
        return;
    }

    document.getElementById("infoQuestions").textContent = test.questions;
    document.getElementById("infoAttempts").textContent = test.attempts;
    document.getElementById("infoTime").textContent = test.time_limit;
    document.getElementById("infoMaxScore").textContent = test.max_score;

    box.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", async () => {
    try {
        const res = await fetch(`${apiUrl}/api/whoami`);
        const data = await res.json();

        if (!data.logged_in || data.role !== "teacher") {
            window.location.href = "/";
            return;
        }

        window.currentUser = data;

        showTeacherTests();
        const dropdown = document.getElementById("testsDropdown");
        dropdown.addEventListener("change", updateTestInfo);

        const deleteBtn = document.getElementById("deleteSelectedTest");
        deleteBtn.addEventListener("click", () => {
            const select = document.getElementById("testsDropdown");
            if (!select.value) return alert("Выберите тест");

            const testId = select.value;
            const testName = select.options[select.selectedIndex].textContent;
            deleteTest(testId, testName);
        });

        const editBtn = document.getElementById("editSelectedTest");
        editBtn.addEventListener("click", () => {
            const select = document.getElementById("testsDropdown");
            if (!select.value) return alert("Выберите тест");

            const testId = select.value;
            window.location.href = `${apiUrl}/teacher/edit_test.html?id=${testId}`
        });

        const assignBtn = document.getElementById("assignTestButton");
        assignBtn.addEventListener("click", () => {
            const select = document.getElementById("testsDropdown");
            if (!select.value) return alert("Выберите тест");

            const testId = select.value;
            window.location.href = `${apiUrl}/teacher/assign_test.html?id=${testId}`;
        });

    } catch (err) {
        console.error(err);
        window.location.href = `${apiUrl}/`;
    }
});

async function deleteTest(testId, testName) {
    if (!confirm(`Вы уверены, что хотите удалить тест "${testName}" вместе со всеми результатами, вопросами и ответами?`)) {
        return;
    }

    try {
        const res = await fetch(`${apiUrl}/api/teacher/delete_test/${testId}`, { method: "DELETE" });
        const data = await res.json();

        if (data.error) {
            alert("Ошибка: " + data.error);
        } else {
            alert(data.message);
            showTeacherTests();
        }
    } catch (err) {
        console.error(err);
        alert("Ошибка при удалении теста!");
    }
}

function backToTeacherDashboard(){
    window.location.href = `${apiUrl}/teacher/dashboard`;
}

function showCreateTestWindow(){
    window.location.href = `${apiUrl}/teacher/create_test`;
}