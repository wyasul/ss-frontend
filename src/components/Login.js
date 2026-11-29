import React, { useState, useEffect } from "react";
import { auth, provider, db } from "../firebase";
import { signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, signOut } from "firebase/auth";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { FaGoogle } from "react-icons/fa"; // Import the Google icon
import "./Login.css";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Enter") {
        handleEmailAuth();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [email, password, isSignUp]); // Dependencies to watch for changes

  const handleLogin = async () => {
    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      const userDocRef = doc(db, "users", user.uid);
      const userDoc = await getDoc(userDocRef);

      if (userDoc.exists()) {
        await setDoc(userDocRef, {
          lastLogin: new Date()
        }, { merge: true });
      } else {
        await setDoc(userDocRef, {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
          firstLogin: new Date(),
          lastLogin: new Date()
        });
      }

      console.log("User signed in and data stored in Firestore:", user);
    } catch (error) {
      console.error("Error during sign-in:", error);
      setError("Failed to sign in with Google.");
    }
  };

  const handleEmailAuth = async () => {
    setError("");  // Reset error message
    setInfo("");
    try {
      if (isSignUp) {
        const result = await createUserWithEmailAndPassword(auth, email, password);
        const user = result.user;

        const userDocRef = doc(db, "users", user.uid);
        await setDoc(userDocRef, {
          uid: user.uid,
          email: user.email,
          firstLogin: new Date(),
          lastLogin: new Date()
        });

        // Require a verified email before the account can be used
        await sendEmailVerification(user);
        await signOut(auth);
        setIsSignUp(false);
        setPassword("");
        setInfo("Account created! Check your email for a verification link, then sign in.");
        console.log("User signed up; verification email sent");
      } else {
        const result = await signInWithEmailAndPassword(auth, email, password);
        const user = result.user;

        if (!user.emailVerified) {
          await sendEmailVerification(user).catch(() => {});
          await signOut(auth);
          setError("Please verify your email first. We just sent you a new verification link.");
          return;
        }

        const userDocRef = doc(db, "users", user.uid);
        await setDoc(userDocRef, {
          lastLogin: new Date()
        }, { merge: true });

        console.log("User signed in and data stored in Firestore:", user);
      }
    } catch (error) {
      console.error("Error during email authentication:", error);
      if (error.code === 'auth/email-already-in-use') {
        setError("That email is already registered. Try signing in instead.");
      } else if (error.code === 'auth/weak-password') {
        setError("Password should be at least 6 characters.");
      } else {
        setError("Invalid email or password. Please try again.");
      }
    }
  };

  return (
    <div className="login-container">
      <div className="login-content">
        <h1>StravaStalker - Conditions Beta Aggregation</h1>
        <button onClick={handleLogin} className="login-button google-button">
          Continue with Google <FaGoogle className="google-icon" />
        </button>
        <div className="separator">Or login with email and password:</div>
        <div className="email-auth">
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="auth-input"
            onKeyDown={(e) => e.key === "Enter" && handleEmailAuth()}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="auth-input"
            onKeyDown={(e) => e.key === "Enter" && handleEmailAuth()}
          />
          {error && <div className="error-message">{error}</div>}
          {info && <div className="info-message">{info}</div>}
          <button onClick={handleEmailAuth} className="auth-button">
            {isSignUp ? "Sign Up" : "Sign In"}
          </button>
          <button onClick={() => setIsSignUp(!isSignUp)} className="toggle-signup-button">
            {isSignUp ? "Already have an account? Sign In" : "Don't have an account? Sign Up"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Login;