import zipfile
import xml.etree.ElementTree as ET
import sqlite3
import glob
import shutil
import os
import sys

def sync_excel_to_db(excel_path=None):
    if not excel_path:
        # Default to rawexcel latest or fallback
        excel_path = os.path.join(os.path.dirname(__file__), '..', 'rawexcel', 'NILAI-CONFIDENTIAL V11NOV26.xlsx')
        if not os.path.exists(excel_path):
            excel_path = os.path.join(os.path.dirname(__file__), '..', 'NILAI-CONFIDENTIAL.xlsx')

    excel_path = os.path.abspath(excel_path)
    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"Excel file not found at: {excel_path}")

    # Find D1 local sqlite
    tms_root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    db_pattern = os.path.join(tms_root, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject', '*.sqlite')
    sqlite_files = glob.glob(db_pattern)
    if not sqlite_files:
        raise FileNotFoundError(f"SQLite DB not found in {db_pattern}")

    db_path = sqlite_files[0]
    bak_path = db_path + '.bak'
    shutil.copy2(db_path, bak_path)
    print(f"[1/5] Backed up database to: {os.path.basename(bak_path)}")

    # Canonical assessments definition
    canonical_assessments = [
        ('TUGAS 1', 6, 75.0, 100.0, 0, 'D'),
        ('ULHAR 1', 7, 75.0, 100.0, 1, 'E'),
        ('TUGAS 1.2', 6, 75.0, 100.0, 2, 'F'),
        ('TUGAS 2.1', 6, 75.0, 100.0, 3, 'G'),
        ('TUGAS 2.2', 6, 75.0, 100.0, 4, 'H'),
        ('ULHAR 2', 7, 75.0, 100.0, 5, 'I'),
        ('TUGAS 3.1', 6, 75.0, 100.0, 6, 'J'),
        ('TUGAS 3.2', 6, 75.0, 100.0, 7, 'K'),
        ('ULHAR 3', 7, 75.0, 100.0, 8, 'L'),
    ]

    print(f"[2/5] Parsing Excel file: {os.path.basename(excel_path)}")
    with zipfile.ZipFile(excel_path, 'r') as z:
        shared_strings = []
        if 'xl/sharedStrings.xml' in z.namelist():
            ss_root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            ns = {'ns': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
            for si in ss_root.findall('ns:si', ns):
                t_list = si.findall('.//ns:t', ns)
                text = "".join(t.text or "" for t in t_list)
                shared_strings.append(text)

        wb_root = ET.fromstring(z.read('xl/workbook.xml'))
        ns = {'ns': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        rels_root = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        rel_map = {rel.attrib['Id']: rel.attrib['Target'] for rel in rels_root.findall('{http://schemas.openxmlformats.org/package/2006/relationships}Relationship')}

        excel_classes = {}
        for s in wb_root.findall('.//ns:sheet', ns):
            s_name = s.attrib.get('name')
            if s_name == 'NOTE':
                continue
            r_id = s.attrib.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
            target = 'xl/' + rel_map.get(r_id, '').lstrip('/')
            sheet_xml = z.read(target)
            sh_root = ET.fromstring(sheet_xml)
            rows = sh_root.findall('.//ns:row', ns)

            students = []
            for r in rows:
                r_idx = int(r.attrib.get('r'))
                if r_idx >= 3:
                    cells = {}
                    for c in r.findall('ns:c', ns):
                        ref = c.attrib.get('r')
                        col = "".join(filter(str.isalpha, ref))
                        c_type = c.attrib.get('t')
                        val_elem = c.find('ns:v', ns)
                        val = val_elem.text if val_elem is not None else None
                        if c_type == 's' and val is not None and val.isdigit():
                            val = shared_strings[int(val)]
                        cells[col] = val

                    nis_raw = cells.get('B')
                    name = cells.get('C')
                    if nis_raw or name:
                        try:
                            nis = str(int(float(nis_raw))) if nis_raw else ""
                        except:
                            nis = str(nis_raw).strip() if nis_raw else ""
                        name = name.strip() if name else ""

                        students.append({
                            'nis': nis,
                            'name': name,
                            'cells': cells
                        })
            excel_classes[s_name] = students

    print(f"[3/5] Connecting to SQLite DB...")
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    # 1. Activate Academic Year 2 and Semester 1
    cur.execute("UPDATE academic_years SET is_active = 0")
    cur.execute("UPDATE academic_years SET is_active = 1 WHERE id = 2")
    cur.execute("UPDATE semesters SET is_active = 0")
    cur.execute("UPDATE semesters SET is_active = 1 WHERE id = 1")

    # 2. Clean test assessments from Class 1 (8.1)
    cur.execute("""
        DELETE FROM scores WHERE assessment_id IN (
            SELECT id FROM assessments 
            WHERE classroom_id = 1 AND (title LIKE 'Tugas A-%' OR title LIKE 'Tugas B-%' OR title LIKE 'Exam-%')
        )
    """)
    cur.execute("""
        DELETE FROM assessments 
        WHERE classroom_id = 1 AND (title LIKE 'Tugas A-%' OR title LIKE 'Tugas B-%' OR title LIKE 'Exam-%')
    """)

    # 3. Standardize columns & upsert scores
    print(f"[4/5] Synchronizing {len(excel_classes)} classes and assessments...")
    total_upserted = 0

    for cls_name, st_list in excel_classes.items():
        cur.execute("SELECT id FROM classrooms WHERE name = ? AND semester_id = 1", (cls_name,))
        row = cur.fetchone()
        if not row:
            continue
        c_id = row[0]

        # Fetch existing assessments
        cur.execute("SELECT id, title FROM assessments WHERE classroom_id = ?", (c_id,))
        existing_asms = {r[1].upper().replace(' ', ''): (r[0], r[1]) for r in cur.fetchall()}

        asm_col_to_id = {}
        for title, cat_id, passing_score, max_score, order_idx, col_letter in canonical_assessments:
            norm_title = title.upper().replace(' ', '')
            if norm_title in existing_asms:
                asm_id, old_title = existing_asms[norm_title]
                cur.execute("""
                    UPDATE assessments 
                    SET title = ?, category_id = ?, passing_score = ?, max_score = ?, order_index = ?
                    WHERE id = ?
                """, (title, cat_id, passing_score, max_score, order_idx, asm_id))
                asm_col_to_id[col_letter] = asm_id
            else:
                cur.execute("""
                    INSERT INTO assessments (classroom_id, category_id, title, passing_score, max_score, order_index)
                    VALUES (?, ?, ?, ?, ?, ?)
                """, (c_id, cat_id, title, passing_score, max_score, order_idx))
                asm_id = cur.lastrowid
                asm_col_to_id[col_letter] = asm_id

        # Student map
        cur.execute("SELECT s.id, s.nis FROM students s JOIN enrollments e ON e.student_id = s.id WHERE e.classroom_id = ?", (c_id,))
        db_students = {r[1]: r[0] for r in cur.fetchall()}

        # Upsert scores
        for st in st_list:
            nis = st['nis']
            st_id = db_students.get(nis)
            if not st_id:
                continue

            cells = st['cells']
            for title, cat_id, passing_score, max_score, order_idx, col_letter in canonical_assessments:
                asm_id = asm_col_to_id[col_letter]
                val = cells.get(col_letter)
                
                raw_sc = None
                fin_sc = None
                is_rem = 0

                if val is not None and str(val).strip() != '':
                    val_str = str(val).strip()
                    if val_str.lower() == 'remidi':
                        col_x = cells.get('X')
                        try:
                            raw_sc = float(col_x) if col_x else 0.0
                        except:
                            raw_sc = 0.0
                        fin_sc = raw_sc
                        is_rem = 1
                    else:
                        try:
                            score_val = float(val_str)
                            raw_sc = score_val
                            fin_sc = score_val
                            is_rem = 1 if score_val < passing_score else 0
                        except ValueError:
                            continue

                if raw_sc is not None:
                    cur.execute("""
                        INSERT INTO scores (assessment_id, student_id, raw_score, remedial_score, final_score, is_remedial)
                        VALUES (?, ?, ?, NULL, ?, ?)
                        ON CONFLICT(assessment_id, student_id) DO UPDATE SET
                            raw_score = excluded.raw_score,
                            final_score = excluded.final_score,
                            is_remedial = excluded.is_remedial
                    """, (asm_id, st_id, raw_sc, fin_sc, is_rem))
                    total_upserted += 1

    conn.commit()
    conn.close()
    print(f"[5/5] Synchronization complete! Total scores synchronized: {total_upserted}")

if __name__ == '__main__':
    arg_file = sys.argv[1] if len(sys.argv) > 1 else None
    sync_excel_to_db(arg_file)

