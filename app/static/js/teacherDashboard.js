checkAccess("teacher").then(() => {
    if (window.currentUser) {
        document.getElementById("teacherName").textContent =
            `Добро пожаловать, ${window.currentUser.name}`;
    }
});

function showTeacherTests() {
    window.location.href = `${apiUrl}/teacher/tests`;
}

function showTeacherResults() {
    window.location.href = `${apiUrl}/teacher/results`;
}

async function logout() {
    await fetch(`${apiUrl}/api/logout`, { method: "POST" });
    window.location.href = `${apiUrl}/`;
}
