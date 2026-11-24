import os
import sys
import zipfile
import time

def main():
    workspace = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    output_zip = os.path.join(workspace, 'mock-test.zip')
    
    exclude_dirs = {
        'node_modules', '.git', '__pycache__', '.venv', 'venv',
        'scratch', 'screenshots', '.vscode', '.idea', 'RBE MOCKS', 'test_restore_sandbox',
        'tests', 'server/tests', 'test'
    }
    exclude_exts = {'.bak', '.pyc', '.log', '.db-wal', '.db-shm', '.db'}
    exclude_root_files = {
        'mock-test.zip', 'content_db.zip', 'parsed_mock_tests.zip',
        'parsed_mock_tests_json.zip', 'audit_report.json'
    }
    exclude_specific_files = {'users.db'}
    
    print(f"Creating zip archive at: {output_zip}")
    start_time = time.time()
    
    file_count = 0
    total_uncompressed = 0
    
    with zipfile.ZipFile(output_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for root, dirs, files in os.walk(workspace):
            # Prune excluded directories in-place
            dirs[:] = [d for d in dirs if d not in exclude_dirs]
            
            rel_dir = os.path.relpath(root, workspace)
            rel_dir_clean = rel_dir.replace('\\', '/')
            
            # Check if inside an excluded directory path
            dir_parts = rel_dir_clean.split('/') if rel_dir != '.' else []
            if any(p in exclude_dirs for p in dir_parts):
                continue
                
            for file in files:
                ext = os.path.splitext(file)[1].lower()
                if ext in exclude_exts or file.endswith('.bak') or '.db-wal' in file or '.db-shm' in file:
                    continue
                # Exclude secret env files, but keep .env.example
                if file.startswith('.env') and not file.endswith('.example'):
                    continue
                # Exclude users database and test user databases
                if file == 'users.db' or file.endswith('users.db') or file.startswith('test_users'):
                    continue
                if file in exclude_specific_files:
                    continue
                if rel_dir == '.' and file in exclude_root_files:
                    continue
                    
                file_path = os.path.join(root, file)
                rel_path = os.path.relpath(file_path, workspace).replace('\\', '/')
                
                try:
                    file_size = os.path.getsize(file_path)
                except OSError:
                    continue
                    
                zf.write(file_path, arcname=rel_path)
                file_count += 1
                total_uncompressed += file_size
                
                if file_count % 500 == 0:
                    print(f"  Archived {file_count} files ({total_uncompressed / (1024*1024):.1f} MB uncompressed)...")

    elapsed = time.time() - start_time
    zip_size = os.path.getsize(output_zip)
    print("\nZip Archive Completed Successfully!")
    print(f"  Target: {output_zip}")
    print(f"  Total files: {file_count}")
    print(f"  Uncompressed size: {total_uncompressed / (1024*1024):.2f} MB")
    print(f"  Compressed size:   {zip_size / (1024*1024):.2f} MB")
    print(f"  Time taken:        {elapsed:.2f} seconds")

if __name__ == '__main__':
    main()
