async function loadDepartments() {
    const res = await fetch(`${apiUrl}/departments`);
    const deps = await res.json();
    const sel = document.getElementById("department");

    sel.innerHTML = '<option value="">Выберите кафедру</option>';

    deps.forEach(d => {
        sel.innerHTML += `<option value="${d.id}">${d.name}</option>`;
    });
}

async function loadGroupsByDepartment() {
    const depId = document.getElementById("department").value;
    const sel = document.getElementById("group");

    sel.innerHTML = '<option value="">Выберите группу</option>';

    if (!depId) return;

    const res = await fetch(`${apiUrl}/groups?department_id=${depId}`);
    const groups = await res.json();

    groups.forEach(g => {
        sel.innerHTML += `<option value="${g.id}">${g.name}</option>`;
    });
}

function updateRole() {
    const role = document.getElementById("role").value;
    const g = document.getElementById("group");
    const d = document.getElementById("department");

    if (role === "student") {
        d.classList.remove("hidden");
        g.classList.remove("hidden");
    } else {
        d.classList.remove("hidden");
        g.classList.add("hidden");
    }
}

async function doRegister() {
    const data = {
        name: document.getElementById("name").value,
        login: document.getElementById("login").value,
        password: document.getElementById("password").value,
        role: document.getElementById("role").value,
        group_id: null,
        department_id: null
    };

    if (data.role === "student") {
        data.group_id = parseInt(document.getElementById("group").value) || null;
    } else {
        data.department_id = parseInt(document.getElementById("department").value) || null;
    }

    const res = await fetch(`${apiUrl}/api/register`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data)
    });

    const out = await res.json();
    if (!res.ok) return alert(out.error);

    alert("Готово!");
    window.location = `${apiUrl}/`;
}

loadDepartments();
updateRole();
