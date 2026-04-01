checkAccess("student").then(async () => {
    if (window.currentUser) {
        let nameText = `Добро пожаловать, ${window.currentUser.name}`;

        try {
            const res = await fetch(`${apiUrl}/api/student/group`);
            const data = await res.json();
            if (data.group) {
                nameText += `. Группа: (${data.group})`;
            }
        } catch (err) {
            console.error("Не удалось загрузить группу студента", err);
        }

        document.getElementById("studentName").textContent = nameText;
    }
});


function showStudentTests() {
    window.location.href = `${apiUrl}/student/tests`;
}

function showStudentResults() {
    window.location.href = `${apiUrl}/student/results`;
}

async function logout() {
    await fetch(`${apiUrl}/api/logout`, { method: "POST" });
    window.location.href = `${apiUrl}/`;
}
