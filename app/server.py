import json
import hashlib
from datetime import date, datetime, timedelta
import os
from functools import wraps
from flask import Flask, request, jsonify, send_from_directory, session, redirect
from flask_session import Session
import psycopg2

app = Flask(__name__, static_folder="static")

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
SESSION_DIR = os.path.join(BASE_DIR, "flask_session")

def get_secret(path):
    with open(path) as f:
        return f.read().strip()

app.config["SECRET_KEY"] = get_secret("/run/secrets/secretkey")
app.config["SESSION_TYPE"] = "filesystem"
app.config["SESSION_FILE_DIR"] = SESSION_DIR
os.makedirs(SESSION_DIR, exist_ok=True)
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = False
app.config["SESSION_PERMANENT"] = False

Session(app)

db_name = get_secret("/run/secrets/db_name")
db_user = get_secret("/run/secrets/db_user")
db_password = get_secret("/run/secrets/db_password")

conn = psycopg2.connect(
    dbname=db_name,
    user=db_user,
    password=db_password,
    host="db",
    port=5432
)

conn.autocommit = True

login_attempts = {}  # { login: {"count": int, "locked_until": datetime} }
MAX_ATTEMPTS = 3
LOCK_TIME = 30


# ===========================================================
# ДЕКОРАТОРЫ ДЛЯ ПРОВЕРКИ ДОСТУПА
# ===========================================================

def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if "user" not in session:
            return jsonify({"error": "Требуется авторизация"}), 401
        return f(*args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = session.get("user")
        if not user or user.get("role") != "admin":
            return jsonify({"error": "Требуются права администратора"}), 403
        return f(*args, **kwargs)
    return decorated


def teacher_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = session.get("user")
        if not user or user.get("role") != "teacher":
            return jsonify({"error": "Требуются права преподавателя"}), 403
        return f(*args, **kwargs)
    return decorated


def student_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = session.get("user")
        if not user or user.get("role") != "student":
            return jsonify({"error": "Требуются права студента"}), 403
        return f(*args, **kwargs)
    return decorated


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


@app.route('/<path:path>')
def serve_static(path):
    return send_from_directory(app.static_folder, path)


@app.route("/debug/session")
def debug_session():
    import os
    files = os.listdir(SESSION_DIR)
    return {
        "cookie": request.cookies.get("session"),
        "folder": SESSION_DIR,
        "files": files,
    }


@app.route("/test_write")
def test_write():
    path = app.config["SESSION_FILE_DIR"]
    file = os.path.join(path, "write_test.txt")
    with open(file, "w") as f:
        f.write("ok")
    return f"written to {file}"


@app.route("/test_read")
def test_read():
    import glob
    path = app.config["SESSION_FILE_DIR"]
    files = glob.glob(os.path.join(path, "*"))
    return {"session_dir": path, "files": files}


# ===================== LOGIN PAGE =====================
@app.route('/')
def index():
    return send_from_directory("static", "login.html")


# ===================== REGISTRATION PAGE =====================
@app.route('/register-page')
def register_page():
    return send_from_directory("static", "register.html")


# ===================== API: Register =====================
@app.route("/api/register", methods=["POST"])
def register():
    data = request.json

    user_login = data.get("login")
    password = data.get("password")
    name = data.get("name")
    role = data.get("role")
    group_id = data.get("group_id")
    department_id = data.get("department_id")

    if not all([user_login, password, name, role]):
        return jsonify({"error": "Заполните все поля"}), 400

    hashed = hash_password(password)

    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT register_user(%s,%s,%s,%s,%s,%s)
            """, (user_login, hashed, name, role, group_id, department_id))
            result = cur.fetchone()[0]

        if "error" in result:
            return jsonify({"error": result["error"]}), 400

        return jsonify({"message": "OK"}), 201

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/departments", methods=["GET"])
def list_departments():
    with conn.cursor() as cur:
        cur.execute("SELECT id, name FROM departments ORDER BY name")
        deps = [{"id": r[0], "name": r[1]} for r in cur.fetchall()]
    return jsonify(deps), 200


@app.route("/groups", methods=["GET"])
def list_groups():
    department_id = request.args.get("department_id", type=int)
    with conn.cursor() as cur:
        if department_id:
            cur.execute("SELECT id, name, department_id FROM groups WHERE department_id=%s ORDER BY name",
                        (department_id,))
        else:
            cur.execute("SELECT id, name, department_id FROM groups ORDER BY name")
        groups = [{"id": r[0], "name": r[1], "department_id": r[2]} for r in cur.fetchall()]
    return jsonify(groups), 200


@app.route("/api/login", methods=["POST"])
def login():
    data = request.json
    login_val = data.get("login")
    password_input = data.get("password")
    password_hash = hash_password(password_input)

    if not login_val or not password_input:
        return jsonify({"error": "Введите логин и пароль"}), 400

    now = datetime.now()

    if login_val not in login_attempts:
        login_attempts[login_val] = {"count": 0, "locked_until": None}

    attempt_info = login_attempts[login_val]

    if attempt_info["locked_until"] and now < attempt_info["locked_until"]:
        remaining = int((attempt_info["locked_until"] - now).total_seconds())
        return jsonify({"error": f"Слишком много попыток. Попробуйте через {remaining} секунд."}), 429

    with conn.cursor() as cur:
        cur.execute("""
        SELECT
            user_id,
            password,
            name,
            role,
            student_id,
            teacher_id
        FROM user_extended
        WHERE login = %s
        """, (login_val,))
        user = cur.fetchone()

    if not user:
        attempt_info["count"] += 1
        if attempt_info["count"] >= MAX_ATTEMPTS:
            attempt_info["locked_until"] = now + timedelta(seconds=LOCK_TIME)
            attempt_info["count"] = 0
        return jsonify({"error": "Неверный логин или пароль"}), 401

    user_id, db_pass, name, role, student_id, teacher_id = user

    if db_pass != password_hash:
        attempt_info["count"] += 1
        if attempt_info["count"] >= MAX_ATTEMPTS:
            attempt_info["locked_until"] = now + timedelta(seconds=LOCK_TIME)
            attempt_info["count"] = 0
        return jsonify({"error": "Неверный логин или пароль"}), 401

    attempt_info["count"] = 0
    attempt_info["locked_until"] = None

    session["user"] = {
        "id": user_id,
        "name": name,
        "role": role,
        "student_id": student_id,
        "teacher_id": teacher_id
    }

    return jsonify({"message": "OK", "role": role})


@app.route("/api/whoami")
@login_required
def whoami():
    user = session.get("user")
    return jsonify({
        "logged_in": True,
        "id": user["id"],
        "name": user["name"],
        "role": user["role"],
        "student_id": user.get("student_id"),
        "teacher_id": user.get("teacher_id"),
    })


@app.route("/api/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect("/")


# ===================================================
# ===================== ADMIN =====================
# ===================================================

@app.route("/admin/dashboard")
@admin_required
def admin_dashboard():
    return send_from_directory("static", "admin.html")


@app.route("/api/admin/users", methods=["GET"])
@admin_required
def list_users():
    with conn.cursor() as cur:
        cur.execute("""
            SELECT
                user_id,
                login,
                name,
                role,
                group_id,
                department_id
            FROM user_extended
            ORDER BY user_id
        """)
        users = []
        for r in cur.fetchall():
            users.append({
                "id": r[0],
                "login": r[1],
                "name": r[2],
                "role": r[3],
                "group_id": r[4],
                "department_id": r[5]
            })
    return jsonify(users)


@app.route("/api/admin/users/<int:user_id>", methods=["DELETE"])
@admin_required
def admin_delete_user(user_id):
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM users WHERE id=%s", (user_id,))
        return jsonify({"message": "OK"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/admin/groups", methods=["POST"])
@admin_required
def admin_create_group():
    data = request.json
    name = data.get("name")
    department_id = data.get("department_id")
    if not all([name, department_id]):
        return jsonify({"error": "Заполните все поля"}), 400

    try:
        with conn.cursor() as cur:
            cur.execute("INSERT INTO groups (name, department_id) VALUES (%s,%s) RETURNING id", (name, department_id))
            group_id = cur.fetchone()[0]
        return jsonify({"message": "OK", "id": group_id})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/admin/groups/<int:group_id>", methods=["DELETE"])
@admin_required
def admin_delete_group(group_id):
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM groups WHERE id=%s", (group_id,))
        return jsonify({"message": "OK"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/admin/departments", methods=["POST"])
@admin_required
def admin_create_department():
    data = request.json
    name = data.get("name")
    if not name:
        return jsonify({"error": "Пропущено имя"}), 400

    try:
        with conn.cursor() as cur:
            cur.execute("INSERT INTO departments (name) VALUES (%s) RETURNING id", (name,))
            dep_id = cur.fetchone()[0]
        return jsonify({"message": "OK", "id": dep_id})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/admin/departments/<int:dep_id>", methods=["DELETE"])
@admin_required
def admin_delete_department(dep_id):
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM departments WHERE id=%s", (dep_id,))
        return jsonify({"message": "OK"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================================================
# ===================== Teacher =====================
# ===================================================

# ===================== TeacherDashboard =====================
@app.route("/teacher/dashboard")
@teacher_required
def teacher_dashboard():
    return send_from_directory("static", "teacherDashboard.html")


# ===================== TeacherTestsPanel =====================
@app.route("/teacher/tests")
@teacher_required
def teacher_tests():
    return send_from_directory("static", "teacherTests.html")


@app.route("/api/teacher/tests", methods=["GET"])
@teacher_required
def api_teacher_tests():
    user = session.get("user")
    teacher_id = user.get("teacher_id")

    with conn.cursor() as cur:
        cur.execute("""
            SELECT
                test_id,
                name,
                teacher_id,
                max_score,
                time_limit,
                attempts,
                questions_count
            FROM v_tests_with_questions
            WHERE teacher_id = %s
            ORDER BY test_id
        """, (teacher_id,))
        tests = [{
            "id": t[0],
            "name": t[1],
            "teacher_id": t[2],
            "max_score": t[3],
            "time_limit": t[4],
            "attempts": t[5],
            "questions": t[6]
        } for t in cur.fetchall()]

    return jsonify(tests)


@app.route("/api/teacher/delete_test/<int:test_id>", methods=["DELETE"])
@teacher_required
def delete_test(test_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test:
            return jsonify({"error": "Тест не найден"}), 404
            
        if test[0] != teacher_id:
            return jsonify({"error": "Вы можете удалять только свои тесты"}), 403

        cur.execute("DELETE FROM tests WHERE id=%s", (test_id,))
        conn.commit()

    return jsonify({"message": "Тест и все связанные данные успешно удалены"})


# ===================== TeacherCreateTest =====================
@app.route("/teacher/create_test")
@teacher_required
def teacher_create_test_page():
    return send_from_directory("static", "teacherCreateTest.html")


@app.route("/api/teacher/create_test", methods=["POST"])
@teacher_required
def create_test():
    data = request.json
    teacher_id = data.get("teacher_id")
    name = data.get("name")
    max_score = data.get("max_score")
    time_limit = data.get("time_limit")
    attempts = data.get("attempts")

    user = session.get("user")
    if str(teacher_id) != str(user.get("teacher_id")):
        return jsonify({"error": "Вы можете создавать тесты только для себя"}), 403

    today = date.today()
    with conn.cursor() as cur:
        cur.execute("""
            INSERT INTO tests (teacher_id, name, max_score, time_limit, attempts, created_at, updated_at)
            VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id
        """, (teacher_id, name, max_score, time_limit, attempts, today, today))
        test_id = cur.fetchone()[0]

    return jsonify({"test_id": test_id})


# ===================== TeacherEditTest =====================
@app.route("/teacher/edit_test.html")
@teacher_required
def teacher_edit_test():
    return send_from_directory("static", "teacherEditTest.html")


# ===================== TeacherAddQuestions =====================
@app.route("/api/teacher/add_question", methods=["POST"])
@teacher_required
def add_question():
    data = request.json
    test_id = data.get("test_id")
    description = data.get("description")
    q_type = data.get("type")
    weight = data.get("weight")

    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете добавлять вопросы только к своим тестам"}), 403

        cur.execute("""
            INSERT INTO questions (test_id, description, type, points)
            VALUES (%s,%s,%s,%s) RETURNING id
        """, (test_id, description, q_type, weight))
        question_id = cur.fetchone()[0]
        
    return jsonify({"question_id": question_id})


# ===================== TeacherAddAnswersOptions =====================
@app.route("/api/teacher/add_answer_option", methods=["POST"])
@teacher_required
def add_answer_option():
    data = request.json
    question_id = data.get("question_id")
    description = data.get("description")
    is_correct = data.get("is_correct")

    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("""
            SELECT t.teacher_id 
            FROM questions q
            JOIN tests t ON q.test_id = t.id
            WHERE q.id = %s
        """, (question_id,))
        result = cur.fetchone()
        
        if not result or result[0] != teacher_id:
            return jsonify({"error": "Вы можете добавлять варианты ответов только к своим вопросам"}), 403

        cur.execute("""
            INSERT INTO answer_options (question_id, description, is_correct)
            VALUES (%s,%s,%s) RETURNING id
        """, (question_id, description, is_correct))
        option_id = cur.fetchone()[0]
        
    return jsonify({"option_id": option_id})


# ===================== TeacherGetTest =====================
@app.route("/api/teacher/get_test/<int:test_id>", methods=["GET"])
@teacher_required
def teacher_get_test(test_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test:
            return jsonify({"error": "Тест не найден"}), 404
            
        if test[0] != teacher_id:
            return jsonify({"error": "Вы можете просматривать только свои тесты"}), 403

        cur.execute("SELECT id, name, max_score, time_limit, attempts FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        test_data = {
            "id": test[0],
            "name": test[1],
            "max_score": test[2],
            "time_limit": test[3],
            "attempts": test[4],
            "questions": []
        }

        cur.execute("SELECT id, description, type, points FROM questions WHERE test_id=%s", (test_id,))
        for q in cur.fetchall():
            q_id, desc, qtype, pts = q
            cur.execute("SELECT id, description, is_correct FROM answer_options WHERE question_id=%s", (q_id,))
            options = [{"id": o[0], "description": o[1], "is_correct": o[2]} for o in cur.fetchall()]
            test_data["questions"].append({
                "id": q_id,
                "description": desc,
                "type": qtype,
                "weight": pts,
                "options": options
            })
    return jsonify(test_data)


# ===================== TeacherUpdateTest =====================
@app.route("/api/teacher/update_test/<int:test_id>", methods=["PUT"])
@teacher_required
def update_test(test_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете обновлять только свои тесты"}), 403

    data = request.json
    name = data.get("name")
    max_score = data.get("max_score")
    time_limit = data.get("time_limit")
    attempts = data.get("attempts")

    try:
        with conn.cursor() as cur:
            cur.execute("""
                UPDATE tests
                SET name=%s, max_score=%s, time_limit=%s, attempts=%s, updated_at=%s
                WHERE id=%s
            """, (name, max_score, time_limit, attempts, date.today(), test_id))
        return jsonify({"message": "Тест успешно обновлен"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherUpdateQuestion =====================
@app.route("/api/teacher/update_question/<int:question_id>", methods=["PUT"])
@teacher_required
def update_question(question_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("""
            SELECT t.teacher_id 
            FROM questions q
            JOIN tests t ON q.test_id = t.id
            WHERE q.id = %s
        """, (question_id,))
        result = cur.fetchone()
        
        if not result or result[0] != teacher_id:
            return jsonify({"error": "Вы можете обновлять только свои вопросы"}), 403

    data = request.json
    description = data.get("description")
    q_type = data.get("type")
    weight = data.get("weight")

    try:
        with conn.cursor() as cur:
            cur.execute("""
                UPDATE questions
                SET description=%s, type=%s, points=%s
                WHERE id=%s
            """, (description, q_type, weight, question_id))
        return jsonify({"message": "Вопрос успешно обновлен"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherUpdateOption =====================
@app.route("/api/teacher/update_answer_option/<int:option_id>", methods=["PUT"])
@teacher_required
def update_answer_option(option_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("""
            SELECT t.teacher_id 
            FROM answer_options ao
            JOIN questions q ON ao.question_id = q.id
            JOIN tests t ON q.test_id = t.id
            WHERE ao.id = %s
        """, (option_id,))
        result = cur.fetchone()
        
        if not result or result[0] != teacher_id:
            return jsonify({"error": "Вы можете обновлять только свои варианты ответов"}), 403

    data = request.json
    description = data.get("description")
    is_correct = data.get("is_correct")

    try:
        with conn.cursor() as cur:
            cur.execute("""
                UPDATE answer_options
                SET description=%s, is_correct=%s
                WHERE id=%s
            """, (description, is_correct, option_id))
        return jsonify({"message": "Вариант ответа успешно обновлен"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherDeleteQuestion =====================
@app.route("/api/teacher/delete_question/<int:question_id>", methods=["DELETE"])
@teacher_required
def delete_question_api(question_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT t.teacher_id 
                FROM questions q
                JOIN tests t ON q.test_id = t.id
                WHERE q.id = %s
            """, (question_id,))
            result = cur.fetchone()
            
            if not result or result[0] != teacher_id:
                return jsonify({"error": "Вы можете удалять только свои вопросы"}), 403

            cur.execute("SELECT id FROM questions WHERE id=%s", (question_id,))
            if not cur.fetchone():
                return jsonify({"error": "Вопрос не найден"}), 404

            cur.execute("DELETE FROM answer_options WHERE question_id=%s", (question_id,))
            cur.execute("DELETE FROM questions WHERE id=%s", (question_id,))

        return jsonify({"message": "Вопрос удалён"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherDeleteAnswerOption =====================
@app.route("/api/teacher/delete_answer_option/<int:option_id>", methods=["DELETE"])
@teacher_required
def delete_answer_option_api(option_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT t.teacher_id 
                FROM answer_options ao
                JOIN questions q ON ao.question_id = q.id
                JOIN tests t ON q.test_id = t.id
                WHERE ao.id = %s
            """, (option_id,))
            result = cur.fetchone()
            
            if not result or result[0] != teacher_id:
                return jsonify({"error": "Вы можете удалять только свои варианты ответов"}), 403

            cur.execute("SELECT id FROM answer_options WHERE id=%s", (option_id,))
            if not cur.fetchone():
                return jsonify({"error": "Вариант не найден"}), 404

            cur.execute("DELETE FROM answer_options WHERE id=%s", (option_id,))

        return jsonify({"message": "Вариант ответа удалён"}), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherAssignGroup =====================
@app.route("/teacher/assign_test.html")
@teacher_required
def teacher_assign_test():
    return send_from_directory("static", "teacherAssignTest.html")


# ===================== TeacherAssignGroup =====================
@app.route("/api/teacher/assign_group", methods=["POST"])
@teacher_required
def api_assign_group():
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    data = request.json
    test_id = data.get("test_id")
    group_id = data.get("group_id")
    action = data.get("action")

    if not test_id or not group_id or not action:
        return jsonify({"error": "test_id, group_id and action are required"}), 400

    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете назначать тесты только свои"}), 403

    try:
        with conn.cursor() as cur:
            if action == "assign":
                cur.execute("""
                    INSERT INTO test_group_assignments (test_id, group_id)
                    VALUES (%s, %s)
                    ON CONFLICT (test_id, group_id) DO NOTHING
                    RETURNING id
                """, (test_id, group_id))
                res = cur.fetchone()
                return jsonify({"status": "assigned", "assignment_id": res[0] if res else None}), 201

            elif action == "unassign":
                cur.execute("DELETE FROM test_group_assignments WHERE test_id=%s AND group_id=%s", (test_id, group_id))
                return jsonify({"status": "unassigned"}), 200

            else:
                return jsonify({"error": "Неверное действие"}), 400

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherGetAssignedGroups =====================
@app.route("/api/teacher/get_assigned_groups/<int:test_id>", methods=["GET"])
@teacher_required
def get_assigned_groups(test_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете просматривать назначенные группы только для своих тестов"}), 403

    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT group_id, group_name
                FROM v_test_assigned_groups
                WHERE test_id = %s
                ORDER BY group_name
            """, (test_id,))

            rows = cur.fetchall()

            groups = [{"group_id": r[0], "group_name": r[1]} for r in rows]

            return jsonify(groups), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ===================== TeacherResults =====================
@app.route("/teacher/results")
@teacher_required
def teacher_results():
    return send_from_directory("static", "teacherResults.html")


@app.route("/api/teacher/get_student_attempts/<int:student_id>/<int:test_id>")
@teacher_required
def teacher_get_student_attempts(student_id, test_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете просматривать результаты только по своим тестам"}), 403

    with conn.cursor() as cur:
        cur.execute("""
            SELECT result_id, attempt, score, time_spent
            FROM v_student_attempts
            WHERE student_id = %s AND test_id = %s
            ORDER BY attempt
        """, (student_id, test_id))

        attempts = [
            {"result_id": r[0], "attempt": r[1], "score": r[2], "time_spent": r[3]}
            for r in cur.fetchall()
        ]

    return jsonify(attempts)


@app.route("/api/teacher/get_attempt_details/<int:result_id>", methods=["GET"])
@teacher_required
def teacher_attempt_details(result_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")

    with conn.cursor() as cur:
        cur.execute("""
            SELECT r.test_id, r.score, r.attempt, r.time_spent, t.name, t.teacher_id
            FROM results r
            JOIN tests t ON t.id = r.test_id
            WHERE r.id = %s
        """, (result_id,))
        row = cur.fetchone()

        if not row:
            return jsonify({"error": "Результат не найден"}), 404

        test_id, score, attempt, time_spent, test_name, test_teacher_id = row
        
        if test_teacher_id != teacher_id:
            return jsonify({"error": "Вы можете просматривать результаты только по своим тестам"}), 403

        cur.execute("""
            SELECT id, description, type, points
            FROM questions
            WHERE test_id=%s
            ORDER BY id
        """, (test_id,))
        questions_raw = cur.fetchall()

        questions = []

        for q_id, desc, q_type, pts in questions_raw:
            cur.execute("""
                SELECT id, description, is_correct
                FROM answer_options
                WHERE question_id=%s
            """, (q_id,))
            opts = [
                {"id": o[0], "description": o[1], "is_correct": o[2]}
                for o in cur.fetchall()
            ]

            cur.execute("""
                SELECT answer_option_id, text_answer
                FROM student_answers
                WHERE result_id=%s AND question_id=%s
            """, (result_id, q_id))
            rows = cur.fetchall()

            selected = [r[0] for r in rows if r[0] is not None]
            text_answer = next((r[1] for r in rows if r[1] is not None), None)

            is_text_correct = None

            if q_type == "text" and text_answer:
                cur.execute("""
                    SELECT 1
                    FROM answer_options
                    WHERE question_id=%s
                      AND LOWER(description) = LOWER(%s)
                      AND is_correct = TRUE
                    LIMIT 1
                """, (q_id, text_answer))

                is_text_correct = cur.fetchone() is not None

            questions.append({
                "id": q_id,
                "description": desc,
                "type": q_type,
                "points": pts,
                "options": opts,
                "selected": selected,
                "text_answer": text_answer,
                "is_correct": is_text_correct
            })

        result = {
            "result_id": result_id,
            "test_id": test_id,
            "test_name": test_name,
            "score": score,
            "attempt": attempt,
            "time_spent": time_spent,
            "questions": questions
        }

        return jsonify(result)


@app.route("/api/teacher/get_best_results/<int:test_id>/<int:group_id>", methods=["GET"])
@teacher_required
def teacher_get_best_results(test_id, group_id):
    user = session.get("user")
    teacher_id = user.get("teacher_id")
    
    with conn.cursor() as cur:
        cur.execute("SELECT teacher_id FROM tests WHERE id=%s", (test_id,))
        test = cur.fetchone()
        
        if not test or test[0] != teacher_id:
            return jsonify({"error": "Вы можете просматривать результаты только по своим тестам"}), 403

    with conn.cursor() as cur:
        cur.execute("""
            SELECT
                student_id,
                student_name,
                score,
                attempt
            FROM v_best_results
            WHERE test_id = %s
              AND group_id = %s
            ORDER BY student_name
        """, (test_id, group_id))

        rows = cur.fetchall()

    results = [
        {"student_id": r[0], "name": r[1], "score": r[2], "attempt": r[3]}
        for r in rows
    ]

    return jsonify(results)


# ===================================================
# ===================== Student =====================
# ===================================================

# ===================== StudentDashboard =====================
@app.route("/student/dashboard")
@student_required
def student_dashboard():
    return send_from_directory("static", "studentDashboard.html")


@app.route("/api/student/group", methods=["GET"])
@student_required
def api_student_group():
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 404

    with conn.cursor() as cur:
        cur.execute("SELECT group_id FROM students WHERE id=%s", (student_id,))
        row = cur.fetchone()
        if not row or not row[0]:
            return jsonify({"group": None})

        group_id = row[0]

        cur.execute("SELECT name FROM groups WHERE id=%s", (group_id,))
        group_row = cur.fetchone()
        group_name = group_row[0] if group_row else None

    return jsonify({"group": group_name})


@app.route("/student/tests")
@student_required
def student_tests():
    return send_from_directory("static", "studentTests.html")


@app.route("/student/passTest.html")
@student_required
def student_pass_test():
    return send_from_directory("static", "passTest.html")


# ===================== StudentAssignedTest =====================
@app.route("/api/student/tests", methods=["GET"])
@student_required
def api_student_tests():
    student_id = session.get("user").get("student_id")

    with conn.cursor() as cur:
        cur.execute("SELECT group_id FROM students WHERE id=%s", (student_id,))
        row = cur.fetchone()
        if not row:
            return jsonify({"error": "Студент не найден"}), 404

        group_id = row[0]

        cur.execute("""
            SELECT
                test_id,
                name,
                max_score,
                time_limit,
                attempts,
                questions_count
            FROM v_group_tests
            WHERE group_id = %s
            ORDER BY test_id
        """, (group_id,))

        tests = [{
            "id": t[0],
            "name": t[1],
            "max_score": t[2],
            "time_limit": t[3],
            "attempts": t[4],
            "questions_count": t[5]
        } for t in cur.fetchall()]

    return jsonify(tests)


# ===================== StudentRemainingAttempts =====================
@app.route("/student/get_remaining_attempts")
@student_required
def get_remaining_attempts_route():
    student_id = session.get("user").get("student_id")
    test_id = request.args.get("test_id", type=int)

    if not test_id:
        return jsonify({"error": "Не указан test_id"}), 400

    with conn.cursor() as cur:
        cur.execute("SELECT get_remaining_attempts(%s, %s)", (student_id, test_id))
        remaining = cur.fetchone()[0]

    return jsonify({"remaining": remaining})


# ===================== StudentGetFullTest =====================
@app.route("/student/get_test/<int:test_id>", methods=["GET"])
@student_required
def student_get_test(test_id):
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 403

    with conn.cursor() as cur:
        cur.execute("SELECT group_id FROM students WHERE id=%s", (student_id,))
        student_group = cur.fetchone()
        
        if not student_group or not student_group[0]:
            return jsonify({"error": "Студент не привязан к группе"}), 403
            
        group_id = student_group[0]
        
        cur.execute("""
            SELECT 1 FROM test_group_assignments 
            WHERE test_id=%s AND group_id=%s
        """, (test_id, group_id))
        
        if not cur.fetchone():
            return jsonify({"error": "Тест не назначен вашей группе"}), 403

    with conn.cursor() as cur:
        cur.execute("SELECT get_full_test(%s)", (test_id,))
        test_json = cur.fetchone()[0]
        if not test_json:
            return jsonify({"error": "Тест не найден"}), 404

        cur.execute("""
            SELECT id, time_remaining, started_at, last_activity
            FROM test_attempts
            WHERE student_id = %s AND test_id = %s AND status = 'in_progress'
            """, (student_id, test_id))
        attempt = cur.fetchone()

        if attempt:
            attempt_id, time_remaining, started_at, last_activity = attempt
            cur.execute("""
                SELECT question_id, answer_option_ids, text_answer
                FROM test_attempt_answers
                WHERE attempt_id = %s
            """, (attempt_id,))
            rows = cur.fetchall()
            saved_answers = {}
            for qid, option_ids, text_ans in rows:
                if option_ids is not None:
                    saved_answers[qid] = option_ids
                else:
                    saved_answers[qid] = text_ans or ""
            return jsonify({
                "test": test_json,
                "attempt": {
                    "attempt_id": attempt_id,
                    "time_remaining": time_remaining,
                    "started_at": started_at.isoformat(),
                    "last_activity": last_activity.isoformat()
                },
                "saved_answers": saved_answers
            })

        cur.execute("SELECT time_limit FROM tests WHERE id = %s", (test_id,))
        t = cur.fetchone()
        if not t:
            return jsonify({"error": "Тест не найден (time_limit)"}), 404
        time_limit_minutes = t[0]
        time_seconds = time_limit_minutes * 60

        cur.execute("""
            INSERT INTO test_attempts (student_id, test_id, time_remaining, status)
            VALUES (%s, %s, %s, 'in_progress')
            RETURNING id, started_at, last_activity
        """, (student_id, test_id, time_seconds))
        new_attempt = cur.fetchone()
        attempt_id, started_at, last_activity = new_attempt

        conn.commit()

        return jsonify({
            "test": test_json,
            "attempt": {
                "attempt_id": attempt_id,
                "time_remaining": time_seconds,
                "started_at": started_at.isoformat(),
                "last_activity": last_activity.isoformat()
            },
            "saved_answers": {}
        })


# ===================== Save progress =====================
@app.route("/student/save_progress", methods=["POST"])
@student_required
def save_progress():
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 403

    data = request.json or {}
    attempt_id = data.get("attempt_id")
    time_remaining = data.get("time_remaining")
    answers = data.get("answers", {})

    if attempt_id is None or time_remaining is None:
        return jsonify({"error": "attempt_id и time_remaining обязательны"}), 400

    with conn.cursor() as cur:
        cur.execute("""
            SELECT test_id FROM test_attempts
            WHERE id = %s AND student_id = %s AND status = 'in_progress'
        """, (attempt_id, student_id))
        row = cur.fetchone()
        if not row:
            return jsonify({"error": "Попытка не найдена или неактивна"}), 404

        cur.execute("""
            UPDATE test_attempts
            SET time_remaining = %s, last_activity = NOW()
            WHERE id = %s
        """, (int(time_remaining), attempt_id))

        for qid_str, val in answers.items():
            try:
                qid = int(qid_str)
            except:
                continue

            if isinstance(val, list):
                cur.execute("""
                    INSERT INTO test_attempt_answers (attempt_id, question_id, answer_option_ids, text_answer)
                    VALUES (%s, %s, %s, NULL)
                    ON CONFLICT (attempt_id, question_id)
                    DO UPDATE SET answer_option_ids = EXCLUDED.answer_option_ids, text_answer = NULL
                """, (attempt_id, qid, val))
            else:
                cur.execute("""
                    INSERT INTO test_attempt_answers (attempt_id, question_id, answer_option_ids, text_answer)
                    VALUES (%s, %s, NULL, %s)
                    ON CONFLICT (attempt_id, question_id)
                    DO UPDATE SET text_answer = EXCLUDED.text_answer, answer_option_ids = NULL
                """, (attempt_id, qid, str(val)))

        conn.commit()

    return jsonify({"status": "ok"})


# ===================== StudentSubmitAnswers =====================
@app.route("/student/submit_answers", methods=["POST"])
@student_required
def submit_answers():
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 403

    data = request.json or {}
    attempt_id = data.get("attempt_id")
    provided_answers = data.get("answers")
    provided_time_spent = data.get("time_spent")

    if attempt_id is None:
        return jsonify({"error": "attempt_id обязательно"}), 400

    with conn.cursor() as cur:
        cur.execute("""
            SELECT test_id, time_remaining, status
            FROM test_attempts
            WHERE id = %s AND student_id = %s
        """, (attempt_id, student_id))
        row = cur.fetchone()
        if not row:
            return jsonify({"error": "Попытка не найдена"}), 404

        test_id, time_remaining, status = row
        if status != 'in_progress':
            return jsonify({"error": "Попытка не в состоянии in_progress"}), 400

        if provided_answers is None:
            cur.execute("""
                SELECT question_id, answer_option_ids, text_answer
                FROM test_attempt_answers
                WHERE attempt_id = %s
            """, (attempt_id,))
            rows = cur.fetchall()
            answers_payload = []
            for qid, option_ids, text_ans in rows:
                if option_ids is not None:
                    answers_payload.append({
                        "question_id": qid,
                        "selected_options": option_ids
                    })
                else:
                    answers_payload.append({
                        "question_id": qid,
                        "text_answer": text_ans or ""
                    })
        else:
            answers_payload = provided_answers

        if provided_time_spent is not None:
            time_spent = int(provided_time_spent)
        else:
            cur.execute("SELECT time_limit FROM tests WHERE id = %s", (test_id,))
            t = cur.fetchone()
            if not t:
                return jsonify({"error": "Тест не найден при вычислении времени"}), 404
            time_limit_minutes = t[0]
            time_spent = time_limit_minutes * 60 - int(time_remaining)

        try:
            cur.execute("SELECT submit_test(%s, %s, %s, %s)",
                        (student_id, test_id, time_spent, json.dumps(answers_payload)))
            result = cur.fetchone()[0]
        except Exception as e:
            conn.rollback()
            return jsonify({"error": str(e)}), 400

        cur.execute("""
            UPDATE test_attempts
            SET status = 'finished', last_activity = NOW()
            WHERE id = %s
        """, (attempt_id,))

        conn.commit()
        return jsonify(result)


@app.route("/student/results")
@student_required
def student_results():
    return send_from_directory("static", "studentResults.html")


@app.route("/api/student/results/tests")
@student_required
def student_results_tests():
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 401

    with conn.cursor() as cur:
        cur.execute("""
            SELECT test_id, test_name
            FROM v_student_tests_results
            WHERE student_id = %s
            ORDER BY test_name
        """, (student_id,))
        rows = cur.fetchall()

    tests = [{"id": r[0], "name": r[1]} for r in rows]
    return jsonify(tests)


@app.route("/api/student/results/get_attempts/<int:test_id>")
@student_required
def student_results_attempts(test_id):
    student_id = session.get("user").get("student_id")
    
    if not student_id:
        return jsonify({"error": "Студент не найден"}), 401

    with conn.cursor() as cur:
        cur.execute("""
            SELECT id AS result_id, attempt, score, time_spent
            FROM results
            WHERE student_id = %s AND test_id = %s
            ORDER BY attempt
        """, (student_id, test_id))

        attempts = [
            {
                "result_id": r[0],
                "attempt": r[1],
                "score": r[2],
                "time_spent": r[3]
            }
            for r in cur.fetchall()
        ]

    return jsonify(attempts)


@app.route("/api/student/get_attempt_details/<int:result_id>", methods=["GET"])
def student_attempt_details(result_id):
    with conn.cursor() as cur:

        cur.execute("""
            SELECT r.test_id, r.score, r.attempt, r.time_spent, t.name
            FROM results r
            JOIN tests t ON t.id = r.test_id
            WHERE r.id = %s
        """, (result_id,))
        row = cur.fetchone()

        if not row:
            return jsonify({"error": "Результат не найден"}), 404

        test_id, score, attempt, time_spent, test_name = row

        cur.execute("""
            SELECT id, description, type, points
            FROM questions
            WHERE test_id=%s
            ORDER BY id
        """, (test_id,))
        questions_raw = cur.fetchall()

        questions = []

        for q_id, desc, q_type, pts in questions_raw:
            cur.execute("""
                SELECT id, description, is_correct
                FROM answer_options
                WHERE question_id=%s
            """, (q_id,))
            opts = [
                {"id": o[0], "description": o[1], "is_correct": o[2]}
                for o in cur.fetchall()
            ]

            cur.execute("""
                SELECT answer_option_id, text_answer
                FROM student_answers
                WHERE result_id=%s AND question_id=%s
            """, (result_id, q_id))
            rows = cur.fetchall()

            selected = [r[0] for r in rows if r[0] is not None]
            text_answer = next((r[1] for r in rows if r[1] is not None), None)

            is_text_correct = None

            if q_type == "text" and text_answer:
                cur.execute("""
                    SELECT 1
                    FROM answer_options
                    WHERE question_id=%s
                      AND LOWER(description) = LOWER(%s)
                      AND is_correct = TRUE
                    LIMIT 1
                """, (q_id, text_answer))

                is_text_correct = cur.fetchone() is not None

            questions.append({
                "id": q_id,
                "description": desc,
                "type": q_type,
                "points": pts,
                "options": opts,
                "selected": selected,
                "text_answer": text_answer,
                "is_correct": is_text_correct
            })

        result = {
            "result_id": result_id,
            "test_id": test_id,
            "test_name": test_name,
            "score": score,
            "attempt": attempt,
            "time_spent": time_spent,
            "questions": questions
        }

        return jsonify(result)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=28691, debug=True)
