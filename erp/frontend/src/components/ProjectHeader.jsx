import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BsCheckLg, BsPalette } from "react-icons/bs";
import eliteLogo from "../assets/logos/elite_logo.png";
import { APP_THEMES } from "../config/themes";
import { BellIcon, HomeIcon, LogoutIcon, MessageIcon } from "./AppIcons";

function ProjectHeader({
                           title = "EliteOne",
                           homeTo = "/",
                           username = "Guest",
                           role = "Visitor",
                           onLogout,
                           taskAlerts = {count: 0, items: []},
                           messageAlerts = {count: 0, items: []},
                           layoutDrawingAlerts = {count: 0, items: []},
                           activeTheme = "indigo",
                           onThemeChange,
                       }) {
    const navigate = useNavigate();
    const [themeMenuOpen, setThemeMenuOpen] = useState(false);
    const themePickerRef = useRef(null);

    useEffect(() => {
        if (!themeMenuOpen) return undefined;
        const handleOutsideClick = (event) => {
            if (themePickerRef.current && !themePickerRef.current.contains(event.target)) {
                setThemeMenuOpen(false);
            }
        };
        const handleEscape = (event) => {
            if (event.key === "Escape") setThemeMenuOpen(false);
        };
        document.addEventListener("mousedown", handleOutsideClick);
        document.addEventListener("keydown", handleEscape);
        return () => {
            document.removeEventListener("mousedown", handleOutsideClick);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [themeMenuOpen]);

    const currentThemeObj = APP_THEMES.find((t) => t.id === activeTheme) || APP_THEMES[0];

    const openTaskAlertList = () => {
        navigate("/task?alert=tasks");
    };

    const openMessageAlertList = () => {
        navigate("/task?alert=messages");
    };

    const openLayoutDrawingAlertList = () => {
        navigate("/projects/layout-drawing-approval");
    };

    return (
        <header className="project-header">
            <div className="project-header__left">
                <Link className=" project-header__home" to={homeTo}>
                    <HomeIcon className="app-icon"/>
                    <span> Home</span>
                </Link>
            </div>

            {/*Logo and title are disabled*/}
            <strong className="project-header__title">
                <img className="project-header__logo" src={eliteLogo} alt="EliteOne logo"/>
                <span>{title}</span>
            </strong>

            <div className="project-header__right">
                <div className="theme-picker" ref={themePickerRef}>
                    <button
                        type="button"
                        className="theme-picker__btn"
                        onClick={() => setThemeMenuOpen((prev) => !prev)}
                        title={`Theme: ${currentThemeObj.name}`}
                        aria-haspopup="menu"
                        aria-expanded={themeMenuOpen}
                    >
                        <BsPalette aria-hidden="true" />
                        <span
                            className="theme-picker__dot"
                            style={{ backgroundColor: currentThemeObj.swatch }}
                            aria-hidden="true"
                        />
                        <span>Theme</span>
                    </button>
                    {themeMenuOpen ? (
                        <div className="theme-picker__menu" role="menu" aria-label="Choose application theme">
                            {APP_THEMES.map((theme) => {
                                const isActive = theme.id === activeTheme;
                                return (
                                    <button
                                        key={theme.id}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={isActive}
                                        className={`theme-picker__option${isActive ? " theme-picker__option--active" : ""}`}
                                        onClick={() => {
                                            if (onThemeChange) onThemeChange(theme.id);
                                            setThemeMenuOpen(false);
                                        }}
                                    >
                                        <span className="theme-picker__option-left">
                                            <span
                                                className="theme-picker__swatch"
                                                style={{ backgroundColor: theme.swatch }}
                                                aria-hidden="true"
                                            />
                                            <span>{theme.name}</span>
                                        </span>
                                        {isActive ? <BsCheckLg aria-hidden="true" /> : null}
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}
                </div>

                <div className="project-header__alerts">
                    <button
                        type="button"
                        className="project-header__alert-btn"
                        onClick={openTaskAlertList}
                        title="View new tasks"
                    >
                        <BellIcon className="app-icon"/>
                        {taskAlerts.count > 0 ?
                            <span className="project-header__alert-badge">{taskAlerts.count}</span> : null}
                    </button>
                </div>

                <div className="project-header__alerts">
                    <button
                        type="button"
                        className="project-header__alert-btn"
                        onClick={openLayoutDrawingAlertList}
                        title="View pending layout drawing approvals"
                    >
                        <BellIcon className="app-icon"/>
                        {layoutDrawingAlerts.count > 0 ?
                            <span className="project-header__alert-badge">{layoutDrawingAlerts.count}</span> : null}
                    </button>
                </div>

                <div className="project-header__alerts">
                    <button
                        type="button"
                        className="project-header__alert-btn"
                        onClick={openMessageAlertList}
                        title="View new task messages"
                    >
                        <MessageIcon className="app-icon"/>
                        {messageAlerts.count > 0 ?
                            <span className="project-header__alert-badge">{messageAlerts.count}</span> : null}
                    </button>
                </div>

                <div className="project-header__identity">
                    <span className="project-header__username">{username}</span>
                    <span className="project-header__role">{role}</span>
                </div>
                <button className="project-header__logout" onClick={onLogout}>
                    <LogoutIcon className="app-icon"/>
                    <span> Logout</span>
                </button>

            </div>
        </header>
    );
}

export default ProjectHeader;

