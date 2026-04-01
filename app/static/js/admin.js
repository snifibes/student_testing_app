document.addEventListener("DOMContentLoaded", async () => {
    const tabs = document.querySelectorAll(".nav-tabs button");
    const panes = document.querySelectorAll(".tab-pane");
    tabs.forEach(btn => {
        btn.addEventListener("click", () => {
            tabs.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            panes.forEach(p => p.classList.add("hidden"));
            document.getElementById(btn.dataset.tab + "-pane").classList.remove("hidden");
        });
    });

    await loadAll();

    document.getElementById("createUserBtn").onclick = async () => {
        const login = document.getElementById("newUserLogin").value;
        const name = document.getElementById("newUserName").value;
        const password = document.getElementById("newUserPassword").value;
        const role = document.getElementById("newUserRole").value;
        const group_id = document.getElementById("newUserGroup").value || null;
        const department_id = document.getElementById("newUserDepartment").value || null;

        const res = await fetch(`${apiUrl}/api/register`, {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({login,name,password,role,group_id,department_id})
        });
        const data = await res.json();
        if (data.error) alert(data.error); else loadUsers();
    };

    document.getElementById("createGroupBtn").onclick = async () => {
        const name = document.getElementById("newGroupName").value;
        const department_id = document.getElementById("newGroupDepartment").value;
        const res = await fetch(`${apiUrl}/api/admin/groups`, {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({name,department_id})
        });
        const data = await res.json();
        if (data.error) alert(data.error); else loadGroups();
    };

    document.getElementById("createDepartmentBtn").onclick = async () => {
        const name = document.getElementById("newDepartmentName").value;
        const res = await fetch(`${apiUrl}/api/admin/departments`, {
            method: "POST",
            headers: {"Content-Type":"application/json"},
            body: JSON.stringify({name})
        });
        const data = await res.json();
        if (data.error) alert(data.error); else loadDepartments();
    };
});

async function loadAll() {
    await Promise.all([loadDepartments(), loadGroups(), loadUsers()]);
}

async function loadUsers() {
    const res = await fetch(`${apiUrl}/api/admin/users`);
    const users = await res.json();
    const tbody = document.querySelector("#usersTable tbody");
    tbody.innerHTML = "";
    users.forEach(u => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${u.id}</td>
            <td>${u.login}</td>
            <td>${u.name}</td>
            <td>${u.role}</td>
            <td>${u.group_id||''}</td>
            <td>${u.department_id||''}</td>
            <td><button class="btn btn-danger" onclick="deleteUser(${u.id})">Удалить</button></td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadGroups() {
    const res = await fetch(`${apiUrl}/groups`);
    const groups = await res.json();
    const tbody = document.querySelector("#groupsTable tbody");
    tbody.innerHTML = "";
    groups.forEach(g => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${g.id}</td>
            <td>${g.name}</td>
            <td>${g.department_id}</td>
            <td><button class="btn btn-danger" onclick="deleteGroup(${g.id})">Удалить</button></td>
        `;
        tbody.appendChild(tr);
    });

    const groupSelect = document.getElementById("newUserGroup");
    groupSelect.innerHTML = `<option value="">-</option>` + groups.map(g => `<option value="${g.id}">${g.name}</option>`).join("");
}

async function loadDepartments() {
    const res = await fetch(`${apiUrl}/departments`);
    const deps = await res.json();
    const tbody = document.querySelector("#departmentsTable tbody");
    tbody.innerHTML = "";
    deps.forEach(d => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${d.id}</td>
            <td>${d.name}</td>
            <td><button class="btn btn-danger" onclick="deleteDepartment(${d.id})">Удалить</button></td>
        `;
        tbody.appendChild(tr);
    });

    const depSelect1 = document.getElementById("newGroupDepartment");
    const depSelect2 = document.getElementById("newUserDepartment");
    depSelect1.innerHTML = deps.map(d => `<option value="${d.id}">${d.name}</option>`).join("");
    depSelect2.innerHTML = `<option value="">-</option>` + deps.map(d => `<option value="${d.id}">${d.name}</option>`).join("");
}

async function deleteUser(id) {
    if(confirm("Удалить пользователя?")) {
        await fetch(`${apiUrl}/api/admin/users/${id}`,{method:"DELETE"});
        loadUsers();
    }
}
async function deleteGroup(id) {
    if(confirm("Удалить группу?")) {
        await fetch(`${apiUrl}/api/admin/groups/${id}`,{method:"DELETE"});
        loadGroups();
        loadUsers();
   }
}
async function deleteDepartment(id) {
    if(confirm("Удалить кафедру?")) {
        await fetch(`${apiUrl}/api/admin/departments/${id}`,{method:"DELETE"});
        loadDepartments();
        loadGroups();
        loadUsers();
    }
}
