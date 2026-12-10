-- ============================================================================
-- ResQ360 - Supabase Database Schema
-- Run this script in your Supabase Project > SQL Editor
-- ============================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Create User Profiles Table
-- Stores user personal information, medical info, and emergency notes
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
    full_name TEXT,
    phone_number TEXT,
    blood_group TEXT, -- e.g. 'O+', 'A+', 'B-', 'AB+'
    allergies TEXT,   -- e.g. 'Penicillin, Peanuts'
    medical_notes TEXT, -- e.g. 'Asthma, Diabetic'
    emergency_address TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Create Emergency Contacts Table
-- Stores home contacts (family, friends, doctor) to notify during an SOS
CREATE TABLE IF NOT EXISTS public.emergency_contacts (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    name TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    relationship TEXT DEFAULT 'Family', -- e.g. 'Father', 'Mother', 'Spouse', 'Friend', 'Doctor'
    is_primary BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Create SOS Logs Table
-- Records every SOS incident triggered by the user
CREATE TABLE IF NOT EXISTS public.sos_logs (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    sos_type TEXT NOT NULL, -- 'police', 'fire', 'medical'
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    accuracy DOUBLE PRECISION,
    address TEXT,
    nearest_facility_name TEXT,
    nearest_facility_distance_km DOUBLE PRECISION,
    nearest_facility_phone TEXT,
    contacts_notified_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'triggered', -- 'triggered', 'resolved', 'canceled'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sos_logs ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
CREATE POLICY "Users can view own profile" 
    ON public.profiles FOR SELECT 
    USING (auth.uid() = id);

CREATE POLICY "Users can update own profile" 
    ON public.profiles FOR UPDATE 
    USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile" 
    ON public.profiles FOR INSERT 
    WITH CHECK (auth.uid() = id);

-- Emergency Contacts Policies
CREATE POLICY "Users can view own contacts" 
    ON public.emergency_contacts FOR SELECT 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own contacts" 
    ON public.emergency_contacts FOR INSERT 
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own contacts" 
    ON public.emergency_contacts FOR UPDATE 
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own contacts" 
    ON public.emergency_contacts FOR DELETE 
    USING (auth.uid() = user_id);

-- SOS Logs Policies
CREATE POLICY "Users can view own sos logs" 
    ON public.sos_logs FOR SELECT 
    USING (auth.uid() = user_id OR user_id IS NULL);

CREATE POLICY "Users can insert sos logs" 
    ON public.sos_logs FOR INSERT 
    WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

-- ============================================================================
-- AUTOMATIC PROFILE CREATION TRIGGER
-- ============================================================================

-- Function to handle new user signup
CREATE OR REPLACE FUNCTION public.handle_new_user() 
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, full_name, phone_number)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
        COALESCE(NEW.raw_user_meta_data->>'phone_number', '')
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to run handle_new_user on auth.users insert
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();
