import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";

type Course = {
  name: string;
  grade: string;
};

type Recommendation = {
  id: number;
  university: string;
  name: string;
  degree: string;
  city: string;
  geographicArea: string;
  description: string;
  admissionAverageRange: {
    min: number;
    max: number;
    typical: number;
  };
  coOp: boolean;
  careerOutcomes: string[];
  interestTags: string[];
  prerequisites: Array<{
    courseCode: string;
    courseName: string;
    minGrade: number | null;
  }>;
  officialUrl: string | null;
  lastVerified: string;
  matchScore: number;
  classification: "reach" | "match" | "safety";
};

type FilterOptions = {
  universities: string[];
  geographicAreas: string[];
};

const suggestedInterests = [
  "computer science",
  "engineering",
  "health",
  "business",
  "design",
  "psychology",
  "environment",
  "co-op"
];

const initialCourses: Course[] = [
  { name: "ENG4U", grade: "86" },
  { name: "MHF4U", grade: "88" },
  { name: "MCV4U", grade: "87" },
  { name: "SCH4U", grade: "84" },
  { name: "SBI4U", grade: "85" }
];

function App() {
  const [courses, setCourses] = useState<Course[]>(initialCourses);
  const [average, setAverage] = useState("");
  const [interests, setInterests] = useState<string[]>(["computer science", "co-op"]);
  const [customInterest, setCustomInterest] = useState("");
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({ universities: [], geographicAreas: [] });
  const [selectedUniversities, setSelectedUniversities] = useState<string[]>([]);
  const [selectedGeographicAreas, setSelectedGeographicAreas] = useState<string[]>([]);
  const [universitySearch, setUniversitySearch] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const calculatedAverage = useMemo(() => {
    const grades = courses.map((course) => Number(course.grade)).filter((grade) => !Number.isNaN(grade));
    if (grades.length === 0) return 0;
    return grades.reduce((sum, grade) => sum + grade, 0) / grades.length;
  }, [courses]);

  const visibleUniversities = useMemo(() => {
    const query = universitySearch.trim().toLowerCase();
    if (!query) {
      return filterOptions.universities;
    }

    return filterOptions.universities.filter((university) => university.toLowerCase().includes(query));
  }, [filterOptions.universities, universitySearch]);

  useEffect(() => {
    async function loadFilterOptions() {
      try {
        const response = await fetch("/api/program-filters");
        if (!response.ok) return;
        const data = (await response.json()) as FilterOptions;
        setFilterOptions(data);
      } catch {
        setFilterOptions({ universities: [], geographicAreas: [] });
      }
    }

    void loadFilterOptions();
  }, []);

  function updateCourse(index: number, field: keyof Course, value: string) {
    setCourses((current) =>
      current.map((course, courseIndex) => (courseIndex === index ? { ...course, [field]: value } : course))
    );
  }

  function addCourse() {
    setCourses((current) => [...current, { name: "", grade: "" }]);
  }

  function removeCourse(index: number) {
    setCourses((current) => current.filter((_, courseIndex) => courseIndex !== index));
  }

  function toggleInterest(interest: string) {
    setInterests((current) =>
      current.includes(interest) ? current.filter((item) => item !== interest) : [...current, interest]
    );
  }

  function toggleValue(value: string, setter: Dispatch<SetStateAction<string[]>>) {
    setter((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  }

  function addCustomInterest() {
    const nextInterest = customInterest.trim().toLowerCase();
    if (!nextInterest || interests.includes(nextInterest)) return;
    setInterests((current) => [...current, nextInterest]);
    setCustomInterest("");
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setError("");

    const validCourses = courses
      .filter((course) => course.name.trim() && course.grade.trim())
      .map((course) => ({ name: course.name.trim(), grade: Number(course.grade) }));

    try {
      const response = await fetch("/api/recommendations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          courses: validCourses,
          average: average ? Number(average) : undefined,
          interests,
          filters: {
            universities: selectedUniversities,
            geographicAreas: selectedGeographicAreas
          }
        })
      });

      if (!response.ok) {
        throw new Error("Could not load recommendations.");
      }

      const data = (await response.json()) as { recommendations: Recommendation[] };
      setRecommendations(data.recommendations);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load recommendations.");
      setRecommendations([]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="intro-band">
        <div>
          <p className="eyebrow">Ontario undergraduate matching</p>
          <h1>UniMatch</h1>
          <p className="intro-copy">
            Enter Grade 12 courses, marks, interests, regions, and universities to find eligible Ontario programs.
          </p>
        </div>
        <div className="summary-panel" aria-label="Profile summary">
          <span>Current average</span>
          <strong>{(average ? Number(average) : calculatedAverage).toFixed(1)}%</strong>
        </div>
      </section>

      <div className="workspace">
        <form className="profile-form" onSubmit={submitProfile}>
          <div className="section-heading">
            <p>Student Profile</p>
            <span>Courses, grades, interests, and filters</span>
          </div>

          <label className="field">
            <span>Top-6 or overall average</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={average}
              onChange={(event) => setAverage(event.target.value)}
              placeholder={`${calculatedAverage.toFixed(1)} calculated`}
            />
          </label>

          <div className="course-list">
            <div className="course-list-header">
              <span>Courses</span>
              <button type="button" className="secondary-button" onClick={addCourse}>
                Add course
              </button>
            </div>

            {courses.map((course, index) => (
              <div className="course-row" key={`${course.name}-${index}`}>
                <input
                  aria-label="Course name or code"
                  value={course.name}
                  onChange={(event) => updateCourse(index, "name", event.target.value)}
                  placeholder="ENG4U or English"
                />
                <input
                  aria-label="Course grade"
                  type="number"
                  min="0"
                  max="100"
                  value={course.grade}
                  onChange={(event) => updateCourse(index, "grade", event.target.value)}
                  placeholder="Grade"
                />
                <button type="button" className="icon-button" onClick={() => removeCourse(index)} aria-label="Remove course">
                  x
                </button>
              </div>
            ))}
          </div>

          <div className="interest-area">
            <span>Interests</span>
            <div className="tag-grid">
              {suggestedInterests.map((interest) => (
                <button
                  type="button"
                  className={interests.includes(interest) ? "tag selected" : "tag"}
                  key={interest}
                  onClick={() => toggleInterest(interest)}
                >
                  {interest}
                </button>
              ))}
            </div>
            <div className="custom-interest">
              <input
                value={customInterest}
                onChange={(event) => setCustomInterest(event.target.value)}
                placeholder="Add another interest"
              />
              <button type="button" className="secondary-button" onClick={addCustomInterest}>
                Add
              </button>
            </div>
          </div>

          <div className="filter-area">
            <div className="filter-heading">
              <span>Geographic areas</span>
              {selectedGeographicAreas.length > 0 && (
                <button type="button" className="text-button" onClick={() => setSelectedGeographicAreas([])}>
                  Clear
                </button>
              )}
            </div>
            <div className="tag-grid">
              {filterOptions.geographicAreas.map((area) => (
                <button
                  type="button"
                  className={selectedGeographicAreas.includes(area) ? "tag selected" : "tag"}
                  key={area}
                  onClick={() => toggleValue(area, setSelectedGeographicAreas)}
                >
                  {area}
                </button>
              ))}
            </div>
          </div>

          <div className="filter-area">
            <div className="filter-heading">
              <span>Universities</span>
              {selectedUniversities.length > 0 && (
                <button type="button" className="text-button" onClick={() => setSelectedUniversities([])}>
                  Clear
                </button>
              )}
            </div>
            <input
              value={universitySearch}
              onChange={(event) => setUniversitySearch(event.target.value)}
              placeholder="Search universities"
            />
            <div className="checkbox-list">
              {visibleUniversities.map((university) => (
                <label className="checkbox-row" key={university}>
                  <input
                    type="checkbox"
                    checked={selectedUniversities.includes(university)}
                    onChange={() => toggleValue(university, setSelectedUniversities)}
                  />
                  <span>{university}</span>
                </label>
              ))}
            </div>
          </div>

          <button className="primary-button" type="submit" disabled={isLoading}>
            {isLoading ? "Finding programs..." : "Find recommendations"}
          </button>

          {error && <p className="error-message">{error}</p>}
        </form>

        <section className="results-panel" aria-live="polite">
          <div className="section-heading">
            <p>Recommendations</p>
            <span>{recommendations.length ? `${recommendations.length} eligible programs` : "Submit a profile to rank programs"}</span>
          </div>

          <div className="results-grid">
            {recommendations.map((program) => (
              <article className="program-card" key={program.id}>
                <div className="card-topline">
                  <span className={`classification ${program.classification}`}>{program.classification}</span>
                  <strong>{program.matchScore}% match</strong>
                </div>
                <h2>{program.name}</h2>
                <p className="school-line">
                  {program.university} - {program.city} - {program.geographicArea}
                </p>
                <p className="description">{program.description}</p>

                <div className="metric-row">
                  <div>
                    <span>Typical average</span>
                    <strong>{program.admissionAverageRange.typical}%</strong>
                  </div>
                  <div>
                    <span>Co-op</span>
                    <strong>{program.coOp ? "Yes" : "No"}</strong>
                  </div>
                </div>

                <div className="prereq-list">
                  <span>Prerequisites</span>
                  <p>
                    {program.prerequisites
                      .map((prerequisite) => `${prerequisite.courseCode}${prerequisite.minGrade ? ` (${prerequisite.minGrade}%+)` : ""}`)
                      .join(", ")}
                  </p>
                </div>

                <div className="mini-tags">
                  {program.interestTags.slice(0, 5).map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>

                {program.officialUrl && (
                  <a className="program-link" href={program.officialUrl} target="_blank" rel="noreferrer">
                    Official program page
                  </a>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

export default App;
