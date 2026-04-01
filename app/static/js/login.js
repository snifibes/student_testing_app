function doLogin() {
    const loginVal = document.getElementById("login").value.trim();
    const passVal = document.getElementById("password").value.trim();

    fetch(`${apiUrl}/api/login`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ login: loginVal, password: passVal }),
        credentials: "include"
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) return alert(data.error);

        if (data.role === "student")
            window.location = `${apiUrl}/student/dashboard`;
        else if (data.role === "admin")
            window.location = `${apiUrl}/admin/dashboard`;
        else
            window.location = `${apiUrl}/teacher/dashboard`;
    });
}
