create type user_role as enum ('student','teacher','admin');
create type course_status as enum ('draft','pending','approved','rejected');

create table profiles(id uuid primary key references auth.users on delete cascade, full_name text not null default '', role user_role not null default 'student', created_at timestamptz default now());
create table courses(id uuid primary key default gen_random_uuid(), teacher_id uuid not null references profiles on delete cascade, title text not null, description text default '', image_url text, subject text not null, grade text not null, price numeric not null default 0 check(price>=0), status course_status not null default 'draft', created_at timestamptz default now());
create table course_sections(id uuid primary key default gen_random_uuid(), course_id uuid not null references courses on delete cascade, title text not null, position int not null default 0);
create table lessons(id uuid primary key default gen_random_uuid(), section_id uuid not null references course_sections on delete cascade, title text not null, youtube_id text check(youtube_id ~ '^[A-Za-z0-9_-]{11}$'), file_url text check(file_url ~ '^https://'), position int not null default 0);
create table enrollments(student_id uuid references profiles on delete cascade, course_id uuid references courses on delete cascade, created_at timestamptz default now(), primary key(student_id,course_id));
create table lesson_progress(student_id uuid references profiles on delete cascade, lesson_id uuid references lessons on delete cascade, completed boolean default false, last_viewed timestamptz default now(), primary key(student_id,lesson_id));
create table favorites(student_id uuid references profiles on delete cascade, course_id uuid references courses on delete cascade, primary key(student_id,course_id));
create table teacher_applications(id uuid primary key default gen_random_uuid(), user_id uuid not null unique references profiles on delete cascade, bio text not null, status text not null default 'pending' check(status in ('pending','approved','rejected')), created_at timestamptz default now());
create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles on delete cascade, message text not null, read boolean default false, created_at timestamptz default now());

create function my_role() returns user_role language sql stable security definer set search_path=public as $$ select role from profiles where id=auth.uid() $$;
create function owns_course(c uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from courses where id=c and teacher_id=auth.uid() and my_role()='teacher') $$;
create function editable_course(c uuid) returns boolean language sql stable security definer set search_path=public as $$ select owns_course(c) and exists(select 1 from courses where id=c and status in ('draft','rejected')) $$;
create function approved_course(c uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from courses where id=c and status='approved') $$;
create function enrolled(c uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from enrollments where course_id=c and student_id=auth.uid()) $$;

create function new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,full_name) values(new.id, coalesce(new.raw_user_meta_data->>'full_name','')); return new; end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();

-- الأدمن فقط يغير الأدوار
create function set_role(target uuid, new_role user_role) returns void language plpgsql security definer set search_path=public as $$
begin if my_role() is distinct from 'admin' then raise exception 'not allowed'; end if; update profiles set role=new_role where id=target; end $$;

do $$ declare t text; begin
 foreach t in array array['profiles','courses','course_sections','lessons','enrollments','lesson_progress','favorites','teacher_applications','notifications'] loop
  execute format('alter table %I enable row level security',t);
  execute format('grant select,insert,update,delete on %I to authenticated',t);
 end loop; end $$;
grant select on courses, course_sections to anon;
revoke insert,update,delete on profiles from anon, authenticated;
grant update(full_name) on profiles to authenticated;

create policy p_read on profiles for select using(id=auth.uid() or my_role()='admin');
create policy p_update on profiles for update using(id=auth.uid()) with check(id=auth.uid());

create policy c_read on courses for select using(status='approved' or teacher_id=auth.uid() or my_role()='admin');
create policy c_insert on courses for insert with check(teacher_id=auth.uid() and my_role()='teacher' and status in ('draft','pending'));
create policy c_update on courses for update using(teacher_id=auth.uid() and my_role()='teacher') with check(teacher_id=auth.uid() and status in ('draft','pending'));
create policy c_delete on courses for delete using(owns_course(id));
create policy c_admin on courses for all using(my_role()='admin') with check(my_role()='admin');

create policy s_read on course_sections for select using(approved_course(course_id) or owns_course(course_id) or my_role()='admin');
create policy s_write on course_sections for all using(editable_course(course_id) or my_role()='admin') with check(editable_course(course_id) or my_role()='admin');
create policy l_read on lessons for select using(exists(select 1 from course_sections s where s.id=section_id and (owns_course(s.course_id) or my_role()='admin' or (enrolled(s.course_id) and approved_course(s.course_id)))));
create policy l_write on lessons for all using(my_role()='admin' or exists(select 1 from course_sections s where s.id=section_id and editable_course(s.course_id)))
 with check(my_role()='admin' or exists(select 1 from course_sections s where s.id=section_id and editable_course(s.course_id)));

create policy e_read on enrollments for select using(student_id=auth.uid() or owns_course(course_id) or my_role()='admin');
create policy e_insert on enrollments for insert with check(student_id=auth.uid() and my_role()='student' and exists(select 1 from courses c where c.id=course_id and c.status='approved' and c.price=0));
create policy lp_own on lesson_progress for all using(student_id=auth.uid()) with check(student_id=auth.uid() and exists(select 1 from lessons l where l.id=lesson_id));
create policy f_own on favorites for all using(student_id=auth.uid()) with check(student_id=auth.uid());
create policy ta_read on teacher_applications for select using(user_id=auth.uid() or my_role()='admin');
create policy ta_insert on teacher_applications for insert with check(user_id=auth.uid() and status='pending');
create policy ta_admin on teacher_applications for update using(my_role()='admin') with check(my_role()='admin');
create policy n_read on notifications for select using(user_id=auth.uid());
create policy n_update on notifications for update using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy n_admin on notifications for insert with check(my_role()='admin');