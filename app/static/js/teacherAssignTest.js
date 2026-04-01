let testId = null;
let allGroups = [];
let assignedGroups = [];
let departments = [];

async function loadDepartments() {
    const res = await fetch(`${apiUrl}/departments`);
    departments = await res.json();

    const sel = document.getElementById("departmentFilter");
    sel.innerHTML = '<option value="">Все кафедры</option>';

    departments.forEach(d => {
        sel.innerHTML += `<option value="${d.id}">${d.name}</option>`;
    });
}

function getSelectedDepartmentId() {
    const dep = document.getElementById("departmentFilter").value;
    return dep ? parseInt(dep) : null;
}

function filterGroupsByDepartment() {
    const depId = document.getElementById("departmentFilter").value;
    renderAllGroups(depId ? parseInt(depId) : null);
}

document.addEventListener("DOMContentLoaded", async () => {
    const url = new URLSearchParams(window.location.search);
    testId = url.get("id");

    if (!testId) {
        alert("Тест не указан");
        window.location.href = `${apiUrl}/teacher/tests`;
        return;
    }

    await loadTestInfo();
    await loadGroups();
    await loadAssignedGroups();

    await loadDepartments();
    renderAllGroups();
    renderAssignedGroups();
});


function goBack() {
    window.location.href = `${apiUrl}/teacher/tests`;
}


async function loadTestInfo() {
    const res = await fetch(`${apiUrl}/api/teacher/get_test/${testId}`);
    const t = await res.json();

    if (t.error) return alert(t.error);

    document.getElementById("testNameHeader").textContent =
        `Тест: ${t.name}`;
}


async function loadGroups() {
    const res = await fetch(`${apiUrl}/groups`);
    allGroups = await res.json();
}


async function loadAssignedGroups() {
    const res = await fetch(`${apiUrl}/api/teacher/get_assigned_groups/${testId}`);
    assignedGroups = await res.json();
}


function renderAllGroups(departmentId = null) {
    const box = document.getElementById("allGroupsList");
    box.innerHTML = "";

    let groupsToShow = allGroups;

    if (departmentId) {
        groupsToShow = allGroups.filter(g => g.department_id === departmentId);
    }

    groupsToShow.forEach(g => {
        const alreadyAssigned = assignedGroups.some(a => a.group_id === g.id);

        const div = document.createElement("div");
        div.classList.add("group-row");

        div.innerHTML = `
            <span>${g.name}</span>
            ${alreadyAssigned
                ? `<button class="small" disabled>✓</button>`
                : `<button class="small" onclick="assignGroup(${g.id})">+</button>`
            }
        `;

        box.appendChild(div);
    });
}

function renderAssignedGroups() {
    const box = document.getElementById("assignedGroupsList");
    box.innerHTML = "";

    assignedGroups.forEach(g => {
        const div = document.createElement("div");
        div.classList.add("group-row");

        div.innerHTML = `
            <span>${g.group_name}</span>
            <button class="small btn-danger" onclick="unassignGroup(${g.group_id})">✕</button>
        `;

        box.appendChild(div);
    });
}


async function assignGroup(groupId) {
    const res = await fetch(`${apiUrl}/api/teacher/assign_group`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            test_id: testId,
            group_id: groupId,
            action: "assign"
        })
    });

    const data = await res.json();
    if (data.error) return alert(data.error);

    await loadAssignedGroups();
    renderAllGroups(getSelectedDepartmentId());
    renderAssignedGroups();
}


async function unassignGroup(groupId) {
    const res = await fetch(`${apiUrl}/api/teacher/assign_group`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            test_id: testId,
            group_id: groupId,
            action: "unassign"
        })
    });

    const data = await res.json();
    if (data.error) return alert(data.error);

    await loadAssignedGroups();
    renderAllGroups(getSelectedDepartmentId());
    renderAssignedGroups();
}
