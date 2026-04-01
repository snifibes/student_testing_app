-- ===========================================================
-- ENUM
-- ===========================================================
CREATE TYPE user_role AS ENUM ('student', 'teacher', 'admin');
CREATE TYPE question_type AS ENUM ('single', 'multiple', 'text');

-- ===========================================================
-- Таблицы
-- ===========================================================

-- Пользователи
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    login VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(100) NOT NULL,
    role user_role NOT NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Кафедры
CREATE TABLE departments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL
);

-- Группы
CREATE TABLE groups (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    department_id INTEGER REFERENCES departments(id) ON DELETE CASCADE
);

-- Преподаватели
CREATE TABLE teachers (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL
);

-- Студенты
CREATE TABLE students (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL
);

-- Тесты
CREATE TABLE tests (
    id SERIAL PRIMARY KEY,
    teacher_id INTEGER REFERENCES teachers(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    max_score INTEGER CHECK (max_score > 0),
    time_limit INTEGER CHECK (time_limit > 0),
    attempts INTEGER CHECK (attempts >= 1),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE test_group_assignments (
    id SERIAL PRIMARY KEY,
    test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    UNIQUE (test_id, group_id)
);

-- Вопросы
CREATE TABLE questions (
    id SERIAL PRIMARY KEY,
    test_id INTEGER REFERENCES tests(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    type question_type NOT NULL,
    points INTEGER CHECK (points > 0)
);

-- Варианты ответов
CREATE TABLE answer_options (
    id SERIAL PRIMARY KEY,
    question_id INTEGER REFERENCES questions(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL
);

-- Результаты тестов
CREATE TABLE results (
    id SERIAL PRIMARY KEY,
    student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
    test_id INTEGER REFERENCES tests(id) ON DELETE CASCADE,
    score INTEGER CHECK (score >= 0),
    attempt INTEGER CHECK (attempt >= 1),
    time_spent INTEGER CHECK (time_spent > 0),
    created_at TIMESTAMP DEFAULT NOW()
);

-- Ответы студентов
CREATE TABLE student_answers (
    id SERIAL PRIMARY KEY,
    result_id INTEGER REFERENCES results(id) ON DELETE CASCADE,
    question_id INTEGER REFERENCES questions(id) ON DELETE CASCADE,
    answer_option_id INTEGER CHECK (answer_option_id >= 0),
    text_answer TEXT
);

-- Промежуточные данные при прохождении студентом теста
CREATE TABLE test_attempts (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    test_id INT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
    started_at TIMESTAMP NOT NULL DEFAULT NOW(),
    last_activity TIMESTAMP NOT NULL DEFAULT NOW(),
    time_remaining INT NOT NULL,  -- в секундах
    status VARCHAR(20) NOT NULL CHECK (status IN ('in_progress', 'finished', 'expired'))
);

CREATE TABLE test_attempt_answers (
    attempt_id INT NOT NULL REFERENCES test_attempts(id) ON DELETE CASCADE,
    question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    answer_option_ids INT[],
    text_answer TEXT,
    PRIMARY KEY (attempt_id, question_id)
);

-- ===========================================================
-- Функции-триггеры
-- ===========================================================

-- Регистрация
CREATE OR REPLACE FUNCTION register_user(
    p_login VARCHAR,
    p_password VARCHAR,
    p_name VARCHAR,
    p_role user_role,
    p_group_id INT DEFAULT NULL,
    p_department_id INT DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
    uid INT;
    sid INT;
    tid INT;
BEGIN
    -- Проверка уникальности логина
    IF EXISTS(SELECT 1 FROM users WHERE login = p_login) THEN
        RAISE EXCEPTION 'Login already exists';
    END IF;

    -- Создаем пользователя
    INSERT INTO users (login, password, name, role)
    VALUES (p_login, p_password, p_name, p_role)
    RETURNING id INTO uid;

    -- Создаем student или teacher с указанной группой/кафедрой
    IF p_role = 'student' THEN
        IF p_group_id IS NULL THEN
            RAISE EXCEPTION 'Student must have a group_id';
        END IF;
        INSERT INTO students (user_id, group_id) VALUES (uid, p_group_id)
        RETURNING id INTO sid;

    ELSIF p_role = 'teacher' THEN
        IF p_department_id IS NULL THEN
            RAISE EXCEPTION 'Teacher must have a department_id';
        END IF;
        INSERT INTO teachers (user_id, department_id) VALUES (uid, p_department_id)
        RETURNING id INTO tid;
    END IF;

    -- Возвращаем JSON с ID
    RETURN json_build_object(
        'user_id', uid,
        'student_id', sid,
        'teacher_id', tid
    );
EXCEPTION WHEN OTHERS THEN
    RETURN json_build_object('error', SQLERRM);
END;
$$ LANGUAGE plpgsql;

-- Автоматическое обновление поля updated_at
CREATE OR REPLACE FUNCTION update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Получение полного теста для студента на прохождение
--CREATE OR REPLACE FUNCTION get_full_test(p_test_id INT)
--RETURNS JSON AS $$
--BEGIN
--    RETURN (
--        SELECT json_build_object(
--            'id', t.id,
--            'name', t.name,
--            'max_score', t.max_score,
--            'time_limit', t.time_limit,
--            'attempts', t.attempts,
--            'questions', json_agg(
--                json_build_object(
--                    'id', q.id,
--                    'description', q.description,
--                    'type', q.type,
--                    'points', q.points,
--                    'options', (
--                        SELECT json_agg(json_build_object('id', ao.id, 'description', ao.description))
--                        FROM answer_options ao
--                        WHERE ao.question_id = q.id
--                    )
--                )
--            )
--        )
--        FROM tests t
--        LEFT JOIN questions q ON t.id = q.test_id
--        WHERE t.id = p_test_id
--        GROUP BY t.id
--    );
--END;
--$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION get_full_test(p_test_id INT)
RETURNS JSON AS $$
BEGIN
    RETURN (
        SELECT json_build_object(
            'id', t.id,
            'name', t.name,
            'max_score', t.max_score,
            'time_limit', t.time_limit,
            'attempts', t.attempts,
            'questions', COALESCE(json_agg(
                json_build_object(
                    'id', q.id,
                    'description', q.description,
                    'type', q.type,
                    'points', q.points,
                    'options',
                        CASE
                            WHEN q.type = 'text' THEN NULL
                            ELSE (
                                SELECT json_agg(
                                    json_build_object(
                                        'id', ao.id,
                                        'description', ao.description
                                    )
                                )
                                FROM answer_options ao
                                WHERE ao.question_id = q.id
                            )
                        END
                )
            ), '[]'::json)
        )
        FROM tests t
        LEFT JOIN questions q ON t.id = q.test_id
        WHERE t.id = p_test_id
        GROUP BY t.id
    );
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION submit_test(
    p_student_id INT,
    p_test_id INT,
    p_time_spent INT,
    p_answers JSON
)
RETURNS JSON AS $$
DECLARE
    new_attempt INT;
    r_id INT;

    total_score NUMERIC := 0;

    q JSON;
    selected_ids INT[];
    correct_ids INT[];
    q_type TEXT;
    q_weight INT;

    test_max_score INT;
    total_weight INT;

    question_score NUMERIC;
    intersection_count INT;

    selected_count INT;
    wrong_count INT;
    correct_texts TEXT[];
    user_text TEXT;

BEGIN
    -- Номер попытки
    SELECT COALESCE(MAX(attempt), 0) + 1
    INTO new_attempt
    FROM results
    WHERE student_id = p_student_id AND test_id = p_test_id;

    -- Максимум баллов за тест
    SELECT max_score
    INTO test_max_score
    FROM tests
    WHERE id = p_test_id;

    -- Сумма всех весов вопросов
    SELECT SUM(points)
    INTO total_weight
    FROM questions
    WHERE test_id = p_test_id;

    IF total_weight IS NULL OR total_weight = 0 THEN
        RAISE EXCEPTION 'Total weight of questions is zero';
    END IF;

    -- Создаём результат
    INSERT INTO results (student_id, test_id, score, attempt, time_spent)
    VALUES (p_student_id, p_test_id, 0, new_attempt, p_time_spent)
    RETURNING id INTO r_id;

    -- Перебор всех ответов
    FOR q IN SELECT * FROM jsonb_array_elements(p_answers::jsonb)
    LOOP
        -- Тип и ВЕС вопроса
        SELECT type, points
        INTO q_type, q_weight
        FROM questions
        WHERE id = (q->>'question_id')::INT;

        -- Баллы за этот вопрос
        question_score :=
            (q_weight::NUMERIC / total_weight::NUMERIC) * test_max_score;

        -- Правильные ответы
        SELECT array_agg(id)
        INTO correct_ids
        FROM answer_options
        WHERE question_id = (q->>'question_id')::INT
          AND is_correct = TRUE;

        -- Выбранные ответы
        selected_ids := ARRAY(
            SELECT jsonb_array_elements_text((q->'selected_options')::jsonb)::INT
        );

        -- Количество совпадений
        SELECT COUNT(*) INTO intersection_count
        FROM (
            SELECT unnest(selected_ids)
            INTERSECT
            SELECT unnest(correct_ids)
        ) s;

        -- Подсчёт баллов
        IF q_type = 'single' THEN
            IF selected_ids[1] = correct_ids[1] THEN
                total_score := total_score + question_score;
            END IF;

        ELSIF q_type = 'multiple' THEN

    	    IF array_length(correct_ids, 1) > 0 THEN
        	selected_count := COALESCE(array_length(selected_ids, 1), 0);
       	        wrong_count := selected_count - intersection_count;
                question_score := question_score * GREATEST(intersection_count - wrong_count, 0) / array_length(correct_ids, 1);
                total_score := total_score + question_score;

    	    END IF;

	ELSIF q_type = 'text' THEN
            SELECT array_agg(LOWER(description))
            INTO correct_texts
            FROM answer_options
            WHERE question_id = (q->>'question_id')::INT
            AND is_correct = TRUE;

            user_text := LOWER(q->>'text_answer');

            IF user_text = ANY(correct_texts) THEN
                total_score := total_score + question_score;
            END IF;


	END IF;

        -- Сохраняем ответы студента
        -- INSERT INTO student_answers (result_id, question_id, answer_option_id)
        -- SELECT r_id, (q->>'question_id')::INT, unnest(selected_ids);
	-- Сохраняем ответы студента
        IF q_type = 'text' THEN

            INSERT INTO student_answers (result_id, question_id, text_answer)
            VALUES (
                r_id,
                (q->>'question_id')::INT,
                q->>'text_answer'
            );

        ELSE

            INSERT INTO student_answers (result_id, question_id, answer_option_id)
            SELECT
                r_id,
                (q->>'question_id')::INT,
                unnest(selected_ids);

        END IF;


    END LOOP;

    -- Финальное округление
    total_score := ROUND(total_score, 2);

    -- Сохраняем результат
    UPDATE results SET score = total_score WHERE id = r_id;

    RETURN json_build_object(
        'result_id', r_id,
        'score', total_score,
        'attempt', new_attempt
    );
END;
$$ LANGUAGE plpgsql;


CREATE OR REPLACE FUNCTION get_remaining_attempts(
    p_student_id INT,
    p_test_id INT
)
RETURNS INT AS $$
DECLARE
    max_attempts INT;
    used_attempts INT;
BEGIN
    -- получаем лимит попыток из таблицы tests
    SELECT t.attempts INTO max_attempts
    FROM tests t
    WHERE t.id = p_test_id;

    -- считаем, сколько раз студент сдавал тест
    SELECT COUNT(*)
    INTO used_attempts
    FROM results
    WHERE student_id = p_student_id
      AND test_id = p_test_id;

    RETURN GREATEST(max_attempts - used_attempts, 0);
END;
$$ LANGUAGE plpgsql;


-- ===========================================================
-- Триггеры
-- ===========================================================

-- После добавления пользователя создаётся студент или преподаватель
-- CREATE TRIGGER trg_user_after_insert
-- AFTER INSERT ON users
-- FOR EACH ROW
-- EXECUTE FUNCTION handle_user_insert();

-- При обновлении пользователей и тестов обновляется updated_at
CREATE TRIGGER trg_users_update_time
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION update_timestamp();

CREATE TRIGGER trg_tests_update_time
BEFORE UPDATE ON tests
FOR EACH ROW
EXECUTE FUNCTION update_timestamp();

-- ===========================================================
-- Аналитика
-- ===========================================================

-- Средний балл студента
CREATE OR REPLACE FUNCTION get_student_avg_score(p_student_id INT)
RETURNS NUMERIC AS $$
DECLARE
    avg_score NUMERIC;
BEGIN
    SELECT AVG(score) INTO avg_score
    FROM results
    WHERE student_id = p_student_id;

    RETURN COALESCE(avg_score, 0);
END;
$$ LANGUAGE plpgsql;

-- Средний балл по тестам преподавателя
CREATE OR REPLACE FUNCTION get_teacher_avg_score(p_teacher_id INT)
RETURNS NUMERIC AS $$
DECLARE
    avg_score NUMERIC;
BEGIN
    SELECT AVG(r.score)
    INTO avg_score
    FROM results r
    JOIN tests t ON r.test_id = t.id
    WHERE t.teacher_id = p_teacher_id;

    RETURN COALESCE(avg_score, 0);
END;
$$ LANGUAGE plpgsql;

-- Топ-N студентов по тесту
CREATE OR REPLACE FUNCTION get_test_top_results(p_test_id INT, p_limit INT DEFAULT 10)
RETURNS TABLE (
    student_id INT,
    student_name VARCHAR,
    score INT,
    attempt INT,
    time_spent INT
) AS $$
BEGIN
    RETURN QUERY
    SELECT s.id, u.name, r.score, r.attempt, r.time_spent
    FROM results r
    JOIN students s ON r.student_id = s.id
    JOIN users u ON s.user_id = u.id
    WHERE r.test_id = p_test_id
    ORDER BY r.score DESC
    LIMIT p_limit;
END;
$$ LANGUAGE plpgsql;

-- Общая статистика теста
CREATE OR REPLACE FUNCTION get_test_summary(p_test_id INT)
RETURNS TABLE (
    avg_score NUMERIC,
    max_score INT,
    min_score INT,
    total_attempts INT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        ROUND(AVG(score), 2),
        MAX(score),
        MIN(score),
        COUNT(*)
    FROM results
    WHERE test_id = p_test_id;
END;
$$ LANGUAGE plpgsql;

-- Подробные результаты студента
CREATE OR REPLACE FUNCTION get_student_detailed_results(p_student_id INT)
RETURNS TABLE (
    test_name VARCHAR,
    teacher_name VARCHAR,
    score INT,
    attempt INT,
    time_spent INT,
    test_date TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        t.name AS test_name,
        u.name AS teacher_name,
        r.score,
        r.attempt,
        r.time_spent,
        r.created_at
    FROM results r
    JOIN tests t ON r.test_id = t.id
    JOIN teachers tch ON t.teacher_id = tch.id
    JOIN users u ON tch.user_id = u.id
    WHERE r.student_id = p_student_id
    ORDER BY r.created_at DESC;
END;
$$ LANGUAGE plpgsql;

-- ===========================================================
-- Индексы
-- ===========================================================
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_students_user_id ON students(user_id);
CREATE INDEX idx_teachers_user_id ON teachers(user_id);
CREATE INDEX idx_tga_group ON test_group_assignments(group_id);
CREATE INDEX idx_results_student_id ON results(student_id);
CREATE INDEX idx_results_test_id ON results(test_id);
CREATE INDEX idx_student_answers_result_id ON student_answers(result_id);
CREATE INDEX idx_questions_test_id ON questions(test_id);

CREATE UNIQUE INDEX ux_test_attempts_active
ON test_attempts (student_id, test_id)
WHERE status = 'in_progress';

CREATE INDEX idx_test_attempts_student_id ON test_attempts(student_id);
CREATE INDEX idx_test_attempts_test_id ON test_attempts(test_id);
CREATE INDEX idx_test_attempts_status ON test_attempts(status);
CREATE INDEX idx_test_attempt_answers_attempt_id ON test_attempt_answers(attempt_id);
CREATE INDEX idx_test_attempt_answers_question_id ON test_attempt_answers(question_id);
-- ===========================================================
-- Представление (VIEW)
-- ===========================================================
CREATE OR REPLACE VIEW user_extended AS
SELECT
    u.id AS user_id,
    u.login,
    u.password,
    u.name,
    u.role,
    s.id AS student_id,
    s.group_id,
    t.id AS teacher_id,
    t.department_id
FROM users u
LEFT JOIN students s ON u.id = s.user_id
LEFT JOIN teachers t ON u.id = t.user_id;

CREATE OR REPLACE VIEW v_best_results AS
SELECT DISTINCT ON (r.student_id, r.test_id)
    r.test_id,
    s.group_id,
    r.student_id,
    u.name AS student_name,
    r.score,
    r.attempt,
    r.time_spent,
    r.created_at
FROM results r
JOIN students s ON r.student_id = s.id
JOIN users u ON s.user_id = u.id
ORDER BY
    r.student_id,
    r.test_id,
    r.score DESC,
    r.attempt DESC;

CREATE OR REPLACE VIEW v_tests_with_questions AS
SELECT
    t.id AS test_id,
    t.teacher_id,
    t.name,
    t.max_score,
    t.time_limit,
    t.attempts,
    t.created_at,
    COUNT(q.id) AS questions_count
FROM tests t
LEFT JOIN questions q ON q.test_id = t.id
GROUP BY t.id;

CREATE OR REPLACE VIEW v_group_tests AS
SELECT
    a.group_id,
    t.id AS test_id,
    t.name,
    t.max_score,
    t.time_limit,
    t.attempts,
    COUNT(q.id) AS questions_count
FROM test_group_assignments a
JOIN tests t ON t.id = a.test_id
LEFT JOIN questions q ON q.test_id = t.id
GROUP BY a.group_id, t.id;

CREATE OR REPLACE VIEW v_test_assigned_groups AS
SELECT
    tga.test_id,
    g.id AS group_id,
    g.name AS group_name,
    g.department_id
FROM test_group_assignments tga
JOIN groups g ON g.id = tga.group_id;

CREATE OR REPLACE VIEW v_student_attempts AS
SELECT
    r.id AS result_id,
    r.student_id,
    r.test_id,
    r.attempt,
    r.score,
    r.time_spent,
    r.created_at
FROM results r;

CREATE OR REPLACE VIEW v_student_tests_results AS
SELECT DISTINCT
    r.student_id,
    r.test_id,
    t.name AS test_name
FROM results r
JOIN tests t ON t.id = r.test_id;

