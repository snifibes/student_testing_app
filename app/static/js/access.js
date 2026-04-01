async function checkAccess(requiredRole = null) {
    const res = await fetch(`${apiUrl}/api/whoami`);
    const data = await res.json();

    if (!data.logged_in) {
        window.location = `${apiUrl}/`;
        return;
    }

    if (requiredRole && data.role !== requiredRole) {
        alert("Нет доступа");
        window.location = `${apiUrl}/`;
        return;
    }

    window.currentUser = data;
}